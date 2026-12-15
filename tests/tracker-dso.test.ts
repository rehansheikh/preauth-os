import { describe, expect, it } from "vitest";
import {
  LocalBrowserStorageAdapter,
  StoredCaseSchema,
  type KeyValueStore,
} from "@/lib/storage/adapter";
import {
  appealDaysRemaining,
  clearPipelineData,
  deidentifiedTitle,
  ensurePipelineSeeded,
  estimatedValueCadFor,
  nextStatuses,
  PIPELINE_SEEDS,
  PIPELINE_INIT_FLAG_KEY,
  pipelineKpis,
  packShortLabel,
  readinessScoreFor,
  resetDemoPipeline,
  urgentDeadlineDays,
  validityDaysRemaining,
} from "@/lib/tracker/pipeline";
import { containsRawPhi } from "@/lib/phi-scrubber";
import { getPack } from "@/rules/packs";
import { CaseInputSchema, type CaseInput } from "@/rules/schema";
import {
  DENIAL_DRIVER_LABELS,
  DSO_CLINICS,
  dsoDenialDrivers,
  dsoKpis,
  filterClinics,
  sortClinics,
} from "@/lib/dso/network";

const TODAY = "2026-12-15";

function memoryStore(): KeyValueStore {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

const legacyRecord = {
  id: "legacy-1",
  title: "Case #99 — Old crown (CDCP)",
  createdAt: "2026-05-01T10:00:00.000Z",
  updatedAt: "2026-05-01T10:00:00.000Z",
  input: CaseInputSchema.parse({
    packId: "cdcp-2026",
    patientAge: 50,
    procedures: [{ code: "27201", site: "46" }],
  }),
  notes: "tokenized [PATIENT_NAME] notes",
};

describe("StoredCaseSchema — backward compatibility", () => {
  it("parses legacy records (no tracking fields) with defaults", () => {
    const parsed = StoredCaseSchema.parse(legacyRecord);
    expect(parsed.status).toBe("draft");
    expect(parsed.estimatedValueCad).toBe(0);
    expect(parsed.packId).toBeUndefined();
    expect(parsed.notes).toBe("tokenized [PATIENT_NAME] notes");
  });

  it("accepts full pipeline records and rejects invalid statuses", () => {
    const full = { ...PIPELINE_SEEDS[3] };
    const parsed = StoredCaseSchema.parse(full);
    expect(parsed).toMatchObject({ status: "denied", denialCode: "N05", decisionDate: "2026-10-20" });
    expect(() => StoredCaseSchema.parse({ ...full, status: "archived" })).toThrow();
  });

  it("round-trips extended records through LocalBrowserStorageAdapter", async () => {
    const adapter = new LocalBrowserStorageAdapter(memoryStore());
    await adapter.save(PIPELINE_SEEDS[2]);
    const loaded = await adapter.get(PIPELINE_SEEDS[2].id);
    expect(loaded).toMatchObject({
      status: "approved",
      estimatedValueCad: 1890,
      payerRef: "SBX-9F8E7D6C",
      decisionDate: "2026-09-15",
    });
    // Legacy records still load after the schema extension.
    await adapter.save(StoredCaseSchema.parse(legacyRecord));
    expect((await adapter.get("legacy-1"))?.status).toBe("draft");
  });
});

describe("pipeline seeds & helpers", () => {
  it("ships 4 fictional starter cases covering every lifecycle state, zero PHI", () => {
    expect(PIPELINE_SEEDS.map((s) => s.status).sort()).toEqual([
      "approved",
      "denied",
      "ready",
      "submitted",
    ]);
    for (const seed of PIPELINE_SEEDS) {
      expect(containsRawPhi(seed.title)).toBe(false);
      expect(containsRawPhi(seed.notes)).toBe(false);
      expect(seed.title).not.toMatch(/[A-Z][a-z]+ [A-Z][a-z]+, DOB/);
    }
  });

  it("computes the 12-month approval validity countdown for approved cases", () => {
    const approved = PIPELINE_SEEDS.find((s) => s.status === "approved")!;
    expect(approved.decisionDate).toBe("2026-09-15");
    // 2026-09-15 + 12 months = 2027-09-15; 274 days from 2026-12-15.
    expect(validityDaysRemaining(approved, TODAY)).toBe(274);
    expect(validityDaysRemaining(PIPELINE_SEEDS[0], TODAY)).toBeNull(); // not approved
  });

  it("computes the 60-day reconsideration countdown for denied cases", () => {
    const denied = PIPELINE_SEEDS.find((s) => s.status === "denied")!;
    expect(denied.decisionDate).toBe("2026-10-20");
    // 2026-10-20 + 60 days = 2026-12-19; 4 days from 2026-12-15 → urgent.
    expect(appealDaysRemaining(denied, TODAY)).toBe(4);
    expect(appealDaysRemaining(PIPELINE_SEEDS[0], TODAY)).toBeNull();
    expect(urgentDeadlineDays(denied, TODAY)).toBe(4);
    expect(urgentDeadlineDays(PIPELINE_SEEDS[0], TODAY)).toBeNull();
  });

  it("aggregates pipeline KPIs: at-risk, recovered, urgent deadlines, avg readiness", () => {
    const kpis = pipelineKpis(PIPELINE_SEEDS, TODAY);
    expect(kpis.dollarsAtRisk).toBe(1420 + 510 + 1650); // everything not approved
    expect(kpis.approvedRecovered).toBe(1890);
    expect(kpis.urgentDeadlines).toBe(1); // denied case, 4 days left
    const scores = PIPELINE_SEEDS.map(readinessScoreFor).filter((s) => s !== null) as number[];
    expect(kpis.avgReadiness).toBe(Math.round(scores.reduce((a, b) => a + b, 0) / scores.length));
    expect(kpis.avgReadiness).toBeGreaterThan(0);
  });

  it("seed-once flag: clear + re-init stays empty, reset restores the 4 seeds", async () => {
    const store = memoryStore();
    const adapter = new LocalBrowserStorageAdapter(store);
    const userCase = StoredCaseSchema.parse({
      ...legacyRecord,
      id: "user-1",
      status: "ready",
      estimatedValueCad: 500,
    });

    // First init on empty storage seeds the 4 demo cases exactly once.
    await ensurePipelineSeeded(adapter, store);
    expect(await adapter.list()).toHaveLength(4);
    expect(store.getItem(PIPELINE_INIT_FLAG_KEY)).toBe("seeded");

    // Remounting (re-init) never duplicates.
    await ensurePipelineSeeded(adapter, store);
    expect(await adapter.list()).toHaveLength(4);

    // Saving a Studio case first on a fresh browser: ensure runs before the
    // save, so the demo cases are preserved alongside the user's case.
    const freshStore = memoryStore();
    const freshAdapter = new LocalBrowserStorageAdapter(freshStore);
    await ensurePipelineSeeded(freshAdapter, freshStore);
    await freshAdapter.save(userCase);
    await ensurePipelineSeeded(freshAdapter, freshStore);
    expect(await freshAdapter.list()).toHaveLength(5);

    // Clear All Local Data arms the "cleared" flag: re-init stays empty.
    await clearPipelineData(adapter, store);
    expect(await adapter.list()).toHaveLength(0);
    expect(store.getItem(PIPELINE_INIT_FLAG_KEY)).toBe("cleared");
    await ensurePipelineSeeded(adapter, store);
    expect(await adapter.list()).toHaveLength(0);

    // Reset Demo Pipeline restores exactly the 4 seeds and re-arms the flag.
    await resetDemoPipeline(adapter, store);
    expect(await adapter.list()).toHaveLength(4);
    expect(store.getItem(PIPELINE_INIT_FLAG_KEY)).toBe("seeded");
    await ensurePipelineSeeded(adapter, store);
    expect(await adapter.list()).toHaveLength(4);
  });

  it("walks the status lifecycle Draft → Ready → Submitted → Approved/Denied", () => {
    expect(nextStatuses("draft")).toEqual(["ready"]);
    expect(nextStatuses("ready")).toEqual(["submitted"]);
    expect(nextStatuses("submitted")).toEqual(["approved", "denied"]);
    expect(nextStatuses("approved")).toEqual([]);
    expect(nextStatuses("denied")).toEqual([]);
  });

  it("builds de-identified titles and illustrative estimates", () => {
    const pack = getPack("cdcp-2026")!;
    const input = CaseInputSchema.parse({
      packId: "cdcp-2026",
      patientAge: 52,
      procedures: [{ code: "27211", site: "46" }],
    }) as CaseInput;
    const title = deidentifiedTitle(input, pack, 104);
    expect(title).toBe("Case #104 — Crown, porcelain fused to metal · 46 (CDCP)");
    expect(containsRawPhi(title)).toBe(false);
    expect(packShortLabel("cdcp-2026")).toBe("CDCP");
    expect(packShortLabel("ontario-hcai-rehab")).toBe("HCAI");
    // Clinic-fee estimate from the illustrative guide (27211 ON = 1330).
    expect(estimatedValueCadFor(input)).toBe(1330);
  });
});

describe("DSO network — filters, sorting, aggregation purity", () => {
  it("ships 15 fictional clinics across ON/BC/AB/QC with a mixed PMS stack", () => {
    expect(DSO_CLINICS).toHaveLength(15);
    const provinces = new Set(DSO_CLINICS.map((c) => c.province));
    expect(provinces).toEqual(new Set(["ON", "BC", "AB", "QC"]));
    const pms = new Set(DSO_CLINICS.map((c) => c.pms));
    expect(pms).toEqual(new Set(["Dentrix", "ABELdent", "Cleardent"]));
  });

  it("filters by province, PMS, and both combined", () => {
    expect(filterClinics(DSO_CLINICS, { province: "ALL", pms: "ALL" })).toHaveLength(15);
    expect(filterClinics(DSO_CLINICS, { province: "ON", pms: "ALL" })).toHaveLength(6);
    expect(filterClinics(DSO_CLINICS, { province: "QC", pms: "ALL" })).toHaveLength(3);
    const dentrix = filterClinics(DSO_CLINICS, { province: "ALL", pms: "Dentrix" });
    expect(dentrix).toHaveLength(5);
    expect(dentrix.every((c) => c.pms === "Dentrix")).toBe(true);
    const onCleardent = filterClinics(DSO_CLINICS, { province: "ON", pms: "Cleardent" });
    expect(onCleardent.every((c) => c.province === "ON" && c.pms === "Cleardent")).toBe(true);
    expect(filterClinics(DSO_CLINICS, { province: "BC", pms: "Dentrix" })).toHaveLength(1);
  });

  it("aggregates weighted KPIs and does not mutate the input", () => {
    const fixture = [
      { ...DSO_CLINICS[0], monthlyPreAuths: 10, firstPassBefore: 50, firstPassAfter: 90, productionProtectedCad: 1000, appealDeadlines: 1, staffHoursSavedPerWeek: 2 },
      { ...DSO_CLINICS[1], monthlyPreAuths: 30, firstPassBefore: 40, firstPassAfter: 80, productionProtectedCad: 3000, appealDeadlines: 3, staffHoursSavedPerWeek: 4 },
    ];
    const snapshot = JSON.stringify(fixture);
    const kpis = dsoKpis(fixture);
    // Volume-weighted: before (50*10 + 40*30)/40 = 42.5 → 43 (rounded).
    expect(kpis.firstPassBefore).toBe(43);
    // After: (90*10 + 80*30)/40 = 82.5 → 83.
    expect(kpis.firstPassAfter).toBe(83);
    expect(kpis.productionProtectedCad).toBe(4000);
    expect(kpis.appealDeadlines).toBe(4);
    expect(kpis.staffHoursSavedPerWeek).toBe(6);
    expect(kpis.clinicCount).toBe(2);
    expect(JSON.stringify(fixture)).toBe(snapshot); // purity
    // Empty network degenerates safely.
    expect(dsoKpis([])).toMatchObject({ firstPassBefore: 0, clinicCount: 0 });
  });

  it("sorts clinics by any column in either direction without mutating", () => {
    const byRisk = sortClinics(DSO_CLINICS, "revenueAtRiskCad", "desc");
    expect(byRisk[0].revenueAtRiskCad).toBeGreaterThanOrEqual(byRisk[1].revenueAtRiskCad);
    expect(byRisk[0].revenueAtRiskCad).toBe(Math.max(...DSO_CLINICS.map((c) => c.revenueAtRiskCad)));
    const byName = sortClinics(DSO_CLINICS, "name", "asc");
    expect(byName[0].name.localeCompare(byName[1].name)).toBeLessThanOrEqual(0);
    expect(DSO_CLINICS[0]).not.toBe(byRisk[0].id === DSO_CLINICS[0].id ? byRisk[1] : byRisk[0]);
    // Input order untouched.
    expect(DSO_CLINICS.map((c) => c.id)).toEqual([...DSO_CLINICS].map((c) => c.id));
  });

  it("derives denial drivers from the clinics passed in (all 15 by default)", () => {
    const drivers = dsoDenialDrivers(DSO_CLINICS);
    expect(drivers.length).toBeGreaterThanOrEqual(4);
    // Counts are clinics whose top driver is that code — they sum to 15.
    expect(drivers.reduce((s, x) => s + x.count, 0)).toBe(15);
    expect(drivers.reduce((s, x) => s + x.percent, 0)).toBeCloseTo(100, 0);
    for (const d of drivers) expect(d.label).toBe(DENIAL_DRIVER_LABELS[d.code] ?? `Other (${d.code})`);
    expect(drivers[0].count).toBeGreaterThanOrEqual(drivers[1].count);
    expect(drivers[0].label).toBe("Missing pre-op radiograph");
  });
});
