import { describe, expect, it } from "vitest";
import {
  crownCodeFor,
  FDI_TEETH,
  implantCodeFor,
  toothByNumber,
  toothStatus,
} from "@/lib/ui/odontogram";
import { applyEvidenceFix, fixLabel, FRESH_AGE_MONTHS } from "@/lib/ui/fix-gap";
import { latencyPill, verdictMeta } from "@/lib/ui/format";
import { tokenizeSegments } from "@/lib/ui/highlight";
import { composePatientBlock, EMPTY_PATIENT, hasPatientFields } from "@/lib/ui/patient-block";
import { BODY_REGIONS, bodyRegionLabel } from "@/lib/ui/body-regions";
import { containsRawPhi, scrubPhi } from "@/lib/phi-scrubber";
import { SEED_CASES } from "@/lib/seed-cases";

describe("odontogram model", () => {
  it("has all 32 FDI teeth in charting order (18–11, 21–28, 48–41, 31–38)", () => {
    expect(FDI_TEETH).toHaveLength(32);
    expect(FDI_TEETH.slice(0, 8).map((t) => t.number)).toEqual([18, 17, 16, 15, 14, 13, 12, 11]);
    expect(FDI_TEETH.slice(8, 16).map((t) => t.number)).toEqual([21, 22, 23, 24, 25, 26, 27, 28]);
    expect(FDI_TEETH.slice(16, 24).map((t) => t.number)).toEqual([48, 47, 46, 45, 44, 43, 42, 41]);
    expect(FDI_TEETH.slice(24, 32).map((t) => t.number)).toEqual([31, 32, 33, 34, 35, 36, 37, 38]);
    expect(new Set(FDI_TEETH.map((t) => t.id)).size).toBe(32);
  });

  it("labels teeth with quadrant and position names", () => {
    expect(toothByNumber(46)?.label).toBe("Tooth 46 — Lower Right 1st Molar");
    expect(toothByNumber(11)?.label).toBe("Tooth 11 — Upper Right Central Incisor");
    expect(toothByNumber(38)?.label).toBe("Tooth 38 — Lower Left 3rd Molar");
    expect(toothByNumber(21)?.label).toBe("Tooth 21 — Upper Left Central Incisor");
    expect(toothByNumber(47)?.name).toBe("Lower Right 2nd Molar");
  });

  it("resolves tooth status with priority selected > missing > implant > prior-crown > healthy", () => {
    const tooth = toothByNumber(46)!;
    const base = { crownHistory: [], implantSites: [], missingTeeth: [] };
    expect(toothStatus(tooth, { ...base, selectedSite: "46" })).toBe("selected");
    // Selected wins even when the tooth is also missing / implant / crowned.
    expect(
      toothStatus(tooth, {
        selectedSite: "46",
        crownHistory: [{ site: "46", monthsAgo: 60 }],
        implantSites: ["46"],
        missingTeeth: ["46"],
      }),
    ).toBe("selected");
    expect(toothStatus(tooth, { ...base, missingTeeth: ["46"] })).toBe("missing");
    expect(toothStatus(tooth, { ...base, implantSites: ["46"] })).toBe("implant");
    expect(toothStatus(tooth, { ...base, crownHistory: [{ site: "46", monthsAgo: 60 }] })).toBe("prior-crown");
    // Crown placed 8+ years ago is no longer "recent".
    expect(toothStatus(tooth, { ...base, crownHistory: [{ site: "46", monthsAgo: 96 }] })).toBe("healthy");
    expect(toothStatus(tooth, base)).toBe("healthy");
    // Other teeth are unaffected by a site-specific crown.
    expect(
      toothStatus(toothByNumber(16)!, { ...base, crownHistory: [{ site: "46", monthsAgo: 60 }] }),
    ).toBe("healthy");
  });

  it("maps crown/implant codes per code system", () => {
    expect(crownCodeFor("CDA")).toBe("27201");
    expect(crownCodeFor("CDT")).toBe("D2740");
    expect(crownCodeFor("HCAI")).toBeUndefined();
    expect(implantCodeFor("CDA", ["79601", "79611"])).toBe("79601");
    expect(implantCodeFor("HCAI", ["GYM-MEMBER"])).toBeUndefined();
  });
});

describe("fix-gap helpers", () => {
  it("sets the failing evidence kind to a fresh age", () => {
    const ages = { radiograph: 14, perio_chart_6pt: null };
    const fixed = applyEvidenceFix(ages, "radiograph");
    expect(fixed).toEqual({ radiograph: FRESH_AGE_MONTHS, perio_chart_6pt: null });
    expect(fixed).not.toBe(ages); // pure: returns a new object
    expect(fixLabel("perio_chart_6pt")).toBe(`Set 6-pt perio chart to ${FRESH_AGE_MONTHS} mo`);
    expect(fixLabel("radiograph")).toBe(`Set radiograph to ${FRESH_AGE_MONTHS} mo`);
  });

  it("round-trips with the engine: a stale radiograph fix flips the item to pass", async () => {
    const { evaluateCase } = await import("@/rules/engine");
    const { getPack } = await import("@/rules/packs");
    const pack = getPack("cdcp-2026")!;
    const input = {
      packId: pack.id,
      patientAge: 50,
      procedures: [{ code: "27201", site: "46", quantity: 1 }],
      evidence: [
        { kind: "radiograph" as const, ageMonths: 14 },
        { kind: "perio_chart_6pt" as const, ageMonths: 2 },
        { kind: "treatment_plan" as const, ageMonths: 1 },
      ],
      history: [],
      existingRestorations: [],
    };
    const before = evaluateCase(pack, input);
    const failing = before.items.find((i) => i.rule === "evidence" && i.status === "fail");
    expect(failing?.evidenceKind).toBe("radiograph");
    const fixedAges = applyEvidenceFix(
      Object.fromEntries(input.evidence.map((e) => [e.kind, e.ageMonths])),
      "radiograph",
    );
    const after = evaluateCase(pack, {
      ...input,
      evidence: input.evidence.map((e) => ({ ...e, ageMonths: fixedAges[e.kind] ?? e.ageMonths })),
    });
    expect(after.items.filter((i) => i.rule === "evidence" && i.status === "fail")).toHaveLength(0);
    expect(after.readinessScore).toBe(100);
    expect(after.verdict).toBe("ready");
  });
});

describe("format helpers", () => {
  it("renders latency pills for Fireworks and the deterministic fallback", () => {
    expect(latencyPill({ provider: "fireworks", latencyMs: 240 })).toBe("240ms · Fireworks");
    expect(latencyPill({ provider: "deterministic", latencyMs: 12 })).toBe("12ms · Deterministic Fallback");
  });

  it("maps every verdict to metadata", () => {
    for (const v of ["ready", "needs_attention", "blocked", "no_preauth_needed"] as const) {
      const m = verdictMeta(v);
      expect(m.label.length).toBeGreaterThan(0);
      expect(["green", "amber", "red", "teal"]).toContain(m.tone);
    }
    expect(verdictMeta("blocked").tone).toBe("red");
    expect(verdictMeta("no_preauth_needed").tone).toBe("teal");
  });
});

describe("token highlighting", () => {
  it("splits scrubbed text into plain and token segments", () => {
    const segs = tokenizeSegments("Call [PHONE] about [CDCP_ID] for [PATIENT_NAME].");
    expect(segs.filter((s) => s.isToken).map((s) => s.text)).toEqual(["[PHONE]", "[CDCP_ID]", "[PATIENT_NAME]"]);
    expect(segs.filter((s) => !s.isToken).map((s) => s.text).join("")).toBe("Call  about  for .");
    expect(tokenizeSegments("no tokens here")).toEqual([{ text: "no tokens here", isToken: false }]);
    expect(tokenizeSegments("[EMAIL_2]")).toEqual([{ text: "[EMAIL_2]", isToken: true }]);
  });
});

describe("patient block composition", () => {
  it("composes a labeled block that the scrubber fully redacts", () => {
    const patient = {
      name: "Jordan Avery",
      dob: "1974-03-18",
      memberId: "12345678901",
      phone: "(416) 555-0199",
      postal: "M5V 2T6",
    };
    const block = composePatientBlock(patient);
    const { text } = scrubPhi(block, { knownNames: [patient.name] });
    expect(containsRawPhi(text)).toBe(false);
    expect(text).not.toContain("Jordan");
    expect(text).not.toContain("Avery");
    expect(text).toContain("[PATIENT_NAME]");
  });

  it("skips empty fields and detects an empty patient", () => {
    expect(composePatientBlock(EMPTY_PATIENT)).toBe("");
    expect(hasPatientFields(EMPTY_PATIENT)).toBe(false);
    expect(hasPatientFields({ ...EMPTY_PATIENT, name: "X" })).toBe(true);
    expect(composePatientBlock({ ...EMPTY_PATIENT, postal: "M5V 2T6" })).toBe("Postal code: M5V 2T6");
  });

  it("every seed case has fictional patient fields the scrubber redacts", () => {
    for (const seed of SEED_CASES) {
      expect(hasPatientFields(seed.patient)).toBe(true);
      const { text } = scrubPhi(composePatientBlock(seed.patient), {
        knownNames: [seed.patient.name],
      });
      expect(containsRawPhi(text)).toBe(false);
    }
  });
});

describe("body regions (OCF-18)", () => {
  it("lists valid site codes that satisfy the engine's site schema", () => {
    expect(BODY_REGIONS.length).toBeGreaterThanOrEqual(12);
    for (const r of BODY_REGIONS) {
      expect(r.code).toMatch(/^[A-Za-z0-9-]{1,12}$/);
      expect(r.label.length).toBeGreaterThan(0);
    }
    expect(bodyRegionLabel("LUMBAR")).toBe("Lumbar spine / low back");
    expect(bodyRegionLabel("UNKNOWN")).toBe("UNKNOWN");
    expect(BODY_REGIONS.some((r) => r.code === "CERVICAL")).toBe(true);
  });
});
