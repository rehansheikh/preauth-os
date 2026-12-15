import { describe, expect, it } from "vitest";
import { StoredCaseSchema, type StoredCase } from "@/lib/storage/adapter";
import { PIPELINE_SEEDS } from "@/lib/tracker/pipeline";
import {
  compareWithNetwork,
  cycleTimeDays,
  dollarsTrendByWeek,
  evidenceCompliance,
  isSeedCase,
  liveCases,
  liveDenialDrivers,
  medianCycleTimeDays,
  medianStageDurations,
  outcomeFunnel,
  recommendedActions,
  weekStartIso,
} from "@/lib/analytics/metrics";
import { casesToCsv, clinicsToCsv, csvCell } from "@/lib/analytics/export";
import {
  DSO_CLINICS,
  dsoDenialDrivers,
  dsoKpis,
  filterClinics,
} from "@/lib/dso/network";
import { generateExecutiveReportPdf } from "@/lib/pdf-generator";
import { containsRawPhi } from "@/lib/phi-scrubber";

const T = "2026-12-01T10:00:00.000Z";

function rec(id: string, overrides: Omit<Partial<StoredCase>, "input"> & { input: unknown }): StoredCase {
  return StoredCaseSchema.parse({
    id,
    title: `Case ${id}`,
    createdAt: T,
    updatedAt: T,
    notes: "",
    estimatedValueCad: 100,
    ...overrides,
  });
}

const crownEvidence = [
  { kind: "radiograph", ageMonths: 2, site: "46" },
  { kind: "perio_chart_6pt", ageMonths: 2 },
  { kind: "treatment_plan", ageMonths: 1 },
];

describe("live re-lint denial-driver Pareto", () => {
  const records: StoredCase[] = [
    // Stale radiograph (14 mo) on an otherwise documented crown → RAD-STALE
    rec("a", {
      status: "draft",
      input: {
        packId: "cdcp-2026",
        patientAge: 52,
        procedures: [{ code: "27211", site: "46" }],
        evidence: [
          { kind: "radiograph", ageMonths: 14, site: "46" },
          { kind: "perio_chart_6pt", ageMonths: 2 },
          { kind: "treatment_plan", ageMonths: 1 },
        ],
      },
    }),
    // Missing perio chart → PERIO-MISS
    rec("b", {
      status: "ready",
      input: {
        packId: "cdcp-2026",
        patientAge: 40,
        procedures: [{ code: "27201", site: "16" }],
        evidence: [
          { kind: "radiograph", ageMonths: 2 },
          { kind: "treatment_plan", ageMonths: 1 },
        ],
      },
    }),
    // No evidence at all → RAD-MISS + PERIO-MISS (+ treatment plan, not a tracked driver)
    rec("c", {
      status: "draft",
      input: { packId: "cdcp-2026", patientAge: 40, procedures: [{ code: "27201", site: "26" }] },
    }),
    // Implant crown → N05 exclusion from re-lint
    rec("d", {
      status: "submitted",
      input: { packId: "cdcp-2026", patientAge: 67, procedures: [{ code: "79601", site: "36" }] },
    }),
    // Prior crown 5 yrs ago on the same tooth → FREQ-CAP
    rec("e", {
      status: "submitted",
      input: {
        packId: "cdcp-2026",
        patientAge: 60,
        procedures: [{ code: "27211", site: "46" }],
        evidence: crownEvidence,
        history: [{ code: "27211", site: "46", monthsAgo: 60 }],
      },
    }),
    // Recorded denial code on a denied case → N05 (no re-lint needed)
    rec("f", {
      status: "denied",
      denialCode: "N05",
      decisionDate: "2026-11-20",
      input: { packId: "cdcp-2026", patientAge: 67, procedures: [{ code: "79601", site: "36" }] },
    }),
    // Approved cases contribute nothing
    rec("g", {
      status: "approved",
      decisionDate: "2026-11-25",
      input: { packId: "cdcp-2026", patientAge: 40, procedures: [{ code: "33111", site: "36" }] },
    }),
  ];

  it("counts exact drivers by re-linting open cases and reading denied codes", () => {
    const drivers = liveDenialDrivers(records);
    const byCode = Object.fromEntries(drivers.map((d) => [d.code, d.count]));
    expect(byCode).toEqual({
      "PERIO-MISS": 2, // b + c
      N05: 2, // d (re-lint) + f (recorded)
      "FREQ-CAP": 1, // e
      "RAD-MISS": 1, // c
      "RAD-STALE": 1, // a
    });
    // Sorted by count desc, then code asc.
    expect(drivers.map((d) => d.code)).toEqual(["N05", "PERIO-MISS", "FREQ-CAP", "RAD-MISS", "RAD-STALE"]);
    // Labels match the DSO network drivers exactly.
    expect(drivers.find((d) => d.code === "RAD-STALE")?.label).toBe("Stale >12 mo X-ray");
    expect(drivers.find((d) => d.code === "N05")?.label).toBe("N05 non-covered implant");
  });

  it("maps top drivers to recommended actions", () => {
    const actions = recommendedActions(liveDenialDrivers(records));
    expect(actions).toHaveLength(3);
    expect(actions[0]).toMatch(/Flag implant cases/); // N05 is tied-first
    expect(recommendedActions([])).toEqual([]);
  });
});

describe("Rule 8 seed honesty — exclusion vs inclusion", () => {
  it("excludes pipeline-seed-* records by default and includes them on request", () => {
    const userCase = rec("user-1", {
      status: "ready",
      input: { packId: "cdcp-2026", patientAge: 40, procedures: [{ code: "33111", site: "11" }] },
    });
    const all = [...PIPELINE_SEEDS, userCase];
    expect(PIPELINE_SEEDS.every(isSeedCase)).toBe(true);
    expect(isSeedCase(userCase)).toBe(false);
    // Default: live analytics see only the user's case.
    expect(liveCases(all).map((r) => r.id)).toEqual(["user-1"]);
    // Toggle on: the 4 demo seeds are included.
    expect(liveCases(all, { includeSeeds: true })).toHaveLength(5);
    // With only seeds present, the default live view is empty.
    expect(liveCases(PIPELINE_SEEDS)).toHaveLength(0);
  });
});

describe("statusHistory cycle-time math", () => {
  it("prefers statusHistory timestamps over the date-only fallback", () => {
    const viaHistory = rec("h1", {
      status: "approved",
      statusHistory: [
        { status: "submitted", at: "2026-11-01T10:00:00.000Z" },
        { status: "approved", at: "2026-11-11T10:00:00.000Z" },
      ],
      // Deliberately contradictory fallback dates — history must win.
      submittedAt: "2026-01-01",
      decisionDate: "2026-01-02",
      input: { packId: "cdcp-2026", patientAge: 40, procedures: [{ code: "33111", site: "11" }] },
    });
    expect(cycleTimeDays(viaHistory)).toBe(10);

    const viaFallback = rec("h2", {
      status: "denied",
      submittedAt: "2026-11-01",
      decisionDate: "2026-11-06",
      input: { packId: "cdcp-2026", patientAge: 40, procedures: [{ code: "33111", site: "11" }] },
    });
    expect(cycleTimeDays(viaFallback)).toBe(5);

    const undecided = rec("h3", {
      status: "submitted",
      submittedAt: "2026-11-01",
      input: { packId: "cdcp-2026", patientAge: 40, procedures: [{ code: "33111", site: "11" }] },
    });
    expect(cycleTimeDays(undecided)).toBeNull();
  });

  it("computes the median across decided cases", () => {
    const mk = (id: string, days: number) =>
      rec(id, {
        status: "approved",
        statusHistory: [
          { status: "submitted", at: "2026-11-01T00:00:00.000Z" },
          { status: "approved", at: new Date(Date.UTC(2026, 10, 1 + days)).toISOString() },
        ],
        input: { packId: "cdcp-2026", patientAge: 40, procedures: [{ code: "33111", site: "11" }] },
      });
    const records = [mk("m1", 10), mk("m2", 5), mk("m3", 20)];
    expect(medianCycleTimeDays(records)).toBe(10); // sorted [5,10,20]
    expect(medianCycleTimeDays([mk("m1", 10), mk("m2", 5)])).toBe(8); // rounded mid of [5,10]
    expect(medianCycleTimeDays([])).toBeNull();
  });

  it("derives median stage durations from statusHistory transitions", () => {
    const r = rec("s1", {
      status: "submitted",
      statusHistory: [
        { status: "draft", at: "2026-11-01T00:00:00.000Z" },
        { status: "ready", at: "2026-11-03T00:00:00.000Z" }, // 2 days in draft
        { status: "submitted", at: "2026-11-04T00:00:00.000Z" }, // 1 day in ready
      ],
      input: { packId: "cdcp-2026", patientAge: 40, procedures: [{ code: "33111", site: "11" }] },
    });
    expect(medianStageDurations([r])).toEqual([
      { status: "draft", days: 2 },
      { status: "ready", days: 1 },
    ]);
  });
});

describe("outcome funnel, compliance, trend & comparison", () => {
  const mk = (id: string, status: StoredCase["status"], extra: Partial<StoredCase> = {}) =>
    rec(id, {
      status,
      input: {
        packId: "cdcp-2026",
        patientAge: 40,
        procedures: [{ code: "27201", site: "46" }],
        evidence: crownEvidence,
      },
      ...extra,
    });

  it("computes funnel counts and first-pass approval rate", () => {
    const records = [mk("1", "draft"), mk("2", "ready"), mk("3", "submitted"), mk("4", "approved"), mk("5", "approved"), mk("6", "denied")];
    const f = outcomeFunnel(records);
    expect(f.counts).toEqual({ draft: 1, ready: 1, submitted: 1, approved: 2, denied: 1 });
    expect(f.firstPassApprovalRate).toBe(67); // 2 / 3
    expect(outcomeFunnel([mk("1", "draft")]).firstPassApprovalRate).toBeNull();
  });

  it("computes evidence-freshness compliance over open cases only", () => {
    const clean = mk("clean", "ready");
    const gap = rec("gap", {
      status: "draft",
      input: { packId: "cdcp-2026", patientAge: 40, procedures: [{ code: "27201", site: "46" }] },
    });
    const approvedWithGap = rec("approved", {
      status: "approved",
      input: { packId: "cdcp-2026", patientAge: 40, procedures: [{ code: "27201", site: "46" }] },
    });
    const c = evidenceCompliance([clean, gap, approvedWithGap]);
    expect(c).toEqual({ openCount: 2, compliantCount: 1, percent: 50 });
    expect(evidenceCompliance([]).percent).toBeNull();
  });

  it("buckets weekly dollars at risk vs recovered from Monday-anchored weeks", () => {
    expect(weekStartIso("2026-12-09")).toBe("2026-12-07"); // Wednesday → Monday
    expect(weekStartIso("2026-12-07")).toBe("2026-12-07"); // Monday → itself
    const records = [
      mk("r1", "submitted", { submittedAt: "2026-12-09", estimatedValueCad: 500 }),
      mk("r2", "approved", { decisionDate: "2026-12-16", estimatedValueCad: 800 }),
      mk("r3", "denied", { submittedAt: "2026-12-08", estimatedValueCad: 250 }),
    ];
    expect(dollarsTrendByWeek(records)).toEqual([
      { weekStart: "2026-12-07", atRiskCad: 750, recoveredCad: 0 },
      { weekStart: "2026-12-14", atRiskCad: 0, recoveredCad: 800 },
    ]);
  });

  it("builds the side-by-side comparison without blending live and network numbers", () => {
    const net = dsoKpis(DSO_CLINICS);
    const rows = compareWithNetwork({ firstPassApprovalRate: 80, avgReadiness: 90, urgentDeadlines: 2 }, DSO_CLINICS);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual({
      metric: "First-pass approval rate",
      mine: "80%",
      network: `${net.firstPassAfter}%`,
    });
    expect(rows[1]).toEqual({ metric: "Average readiness score", mine: "90/100", network: `${net.readinessScore}/100` });
    expect(rows[2]).toEqual({ metric: "Open appeal / urgent deadlines", mine: "2", network: String(net.appealDeadlines) });
    // No decided live cases → em dash, never a fabricated 0%.
    expect(compareWithNetwork({ firstPassApprovalRate: null, avgReadiness: 0, urgentDeadlines: 0 }, DSO_CLINICS)[0].mine).toBe("—");
  });
});

describe("dynamic DSO denial-driver Pareto", () => {
  it("reflects the active Province / PMS filter (derived from filtered clinics)", () => {
    const on = filterClinics(DSO_CLINICS, { province: "ON", pms: "ALL" });
    const onDrivers = dsoDenialDrivers(on);
    expect(on).toHaveLength(6);
    expect(onDrivers.reduce((s, d) => s + d.count, 0)).toBe(6);
    expect(onDrivers[0]).toMatchObject({ code: "RAD-MISS", count: 2 }); // c01 + c06
    expect(onDrivers[0].percent).toBeCloseTo(33.3, 1);

    const bc = filterClinics(DSO_CLINICS, { province: "BC", pms: "ALL" });
    const bcDrivers = dsoDenialDrivers(bc);
    expect(bcDrivers.reduce((s, d) => s + d.count, 0)).toBe(3);
    expect(bcDrivers.map((d) => d.code).sort()).toEqual(["N05", "PERIO-MISS", "RAD-STALE"]); // no RAD-MISS in BC

    const dentrix = filterClinics(DSO_CLINICS, { province: "ALL", pms: "Dentrix" });
    const dxDrivers = dsoDenialDrivers(dentrix);
    expect(dentrix).toHaveLength(5);
    expect(dxDrivers.every((d) => d.count === 1)).toBe(true);
    expect(dxDrivers.map((d) => d.code).sort()).toEqual(["FREQ-CAP", "N05", "PERIO-MISS", "RAD-MISS", "RAD-STALE"]);

    // All 15 clinics across every code.
    expect(dsoDenialDrivers(DSO_CLINICS).reduce((s, d) => s + d.count, 0)).toBe(15);
    // Empty set degenerates safely.
    expect(dsoDenialDrivers([])).toEqual([]);
  });
});

describe("de-identified CSV export", () => {
  it("neutralizes spreadsheet formula-injection prefixes", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("+SUM(A1)")).toBe("'+SUM(A1)");
    expect(csvCell("-2+3")).toBe("'-2+3");
    expect(csvCell("@cmd|' /C calc'!A0")).toBe("'@cmd|' /C calc'!A0");
    expect(csvCell("\t=1")).toBe("'\t=1");
    // Harmless values are untouched.
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell(42)).toBe("42");
    expect(csvCell(undefined)).toBe("");
  });

  it("escapes RFC-4180 quotes, commas and newlines", () => {
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
    // Formula neutralization + quoting compose.
    expect(csvCell('=HYPERLINK("http://evil")')).toBe(`"'=HYPERLINK(""http://evil"")"`);
  });

  it("exports live cases with zero PHI, no notes column, and neutralized titles", () => {
    const hostile = rec("hostile", {
      title: "=cmd|' /C calc'!A0",
      status: "submitted",
      estimatedValueCad: 420,
      submittedAt: "2026-12-01",
      // Notes deliberately contain fake PHI to prove they are never exported.
      notes: "Patient: Jordan Avery, DOB: 1974-03-18, CDCP ID 12345678901, call (416) 555-0199",
      input: { packId: "cdcp-2026", patientAge: 52, procedures: [{ code: "27211", site: "46" }] },
    });
    const csv = casesToCsv([hostile, ...PIPELINE_SEEDS.slice(0, 1)]);
    const lines = csv.split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).not.toContain("notes");
    expect(lines[0]).toContain("estimatedValueCad");
    // Hostile title is neutralized with a leading apostrophe.
    expect(csv).toContain("'=cmd");
    // Notes are excluded entirely — no PHI, raw or tokenized.
    expect(csv).not.toContain("Jordan");
    expect(csv).not.toContain("12345678901");
    expect(containsRawPhi(csv)).toBe(false);
  });

  it("exports the filtered DSO network clinics as CSV with zero PHI", () => {
    const qc = filterClinics(DSO_CLINICS, { province: "QC", pms: "ALL" });
    const csv = clinicsToCsv(qc);
    const lines = csv.split("\r\n");
    expect(lines).toHaveLength(4); // header + 3 QC clinics
    expect(lines[0]).toContain("province");
    expect(lines[0]).toContain("revenueAtRiskCad");
    expect(csv).toContain("Verger Dentaire Saint-Laurent");
    expect(csv).not.toContain("Aurora Dental Centre"); // ON clinic filtered out
    expect(containsRawPhi(csv)).toBe(false);
  });
});

describe("executive report PDF (smoke)", () => {
  it("generates a 1-page PDF for both live and network modes", () => {
    const live = generateExecutiveReportPdf({
      mode: "live",
      generatedAt: "2026-12-15",
      provenance: "MY CLINIC (LIVE) - local browser pipeline, 4 cases - demo seeds excluded",
      kpis: [
        { label: "Dollars at Risk", value: "$3,580.00" },
        { label: "Approved / Recovered", value: "$1,890.00" },
        { label: "Urgent Deadlines < 15 days", value: "1" },
        { label: "Avg Readiness Score", value: "72/100" },
      ],
      funnel: [
        { label: "Draft", value: "1" },
        { label: "Ready", value: "1" },
        { label: "Submitted", value: "1" },
        { label: "Approved", value: "1" },
        { label: "Denied", value: "1" },
        { label: "First-pass rate", value: "50%" },
      ],
      comparison: [
        { metric: "First-pass approval rate", mine: "50%", network: "86%" },
        { metric: "Average readiness score", mine: "72/100", network: "88/100" },
      ],
      denialDrivers: [{ label: "N05 non-covered implant", display: "1 case" }],
      actions: ["Flag implant cases as excluded at the consult and present covered alternatives up front."],
    });
    expect(live.getNumberOfPages()).toBe(1);
    expect(live.output("arraybuffer").byteLength).toBeGreaterThan(1500);

    const network = generateExecutiveReportPdf({
      mode: "network",
      generatedAt: "2026-12-15",
      provenance: "DSO NETWORK (ILLUSTRATIVE DEMO) - fictional 15-clinic dataset",
      kpis: [
        { label: "Network First-Pass Approval Rate", value: "48% → 86%" },
        { label: "Monthly Crown & Denture Production Protected", value: "$674,900.00" },
        { label: "Active 60-Day Appeal Deadlines", value: "16" },
        { label: "Staff Hours Saved / Week", value: "100h" },
      ],
      denialDrivers: [{ label: "Missing pre-op radiograph", display: "5 clinics (33.3%)" }],
      actions: ["Capture a pre-op radiograph at treatment-plan time."],
    });
    expect(network.getNumberOfPages()).toBe(1);
    expect(network.output("arraybuffer").byteLength).toBeGreaterThan(1500);
  });
});
