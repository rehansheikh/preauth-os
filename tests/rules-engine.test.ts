import { describe, expect, it } from "vitest";
import {
  addMonthsIso,
  appealDeadline,
  approvalExpiry,
  copayTierForIncome,
  evaluateCase,
  scoreItems,
  UnknownPackError,
} from "@/rules/engine";
import { getPack, listPacks, summarizePack, _loadPacksForTest } from "@/rules/packs";
import { PolicyPackSchema, type CaseInputRaw, type PolicyPack } from "@/rules/schema";
import { SEED_CASES } from "@/lib/seed-cases";

const cdcp = getPack("cdcp-2026") as PolicyPack;

function run(input: Omit<CaseInputRaw, "packId">, pack: PolicyPack = cdcp) {
  return evaluateCase(pack, { packId: pack.id, ...input });
}

describe("policy packs", () => {
  it("loads all 4 packs and validates them against the schema", () => {
    const ids = listPacks().map((p) => p.id).sort();
    expect(ids).toEqual(["cdcp-2026", "ontario-hcai-rehab", "sunlife-private", "us-delta-dental"]);
    for (const p of listPacks()) expect(PolicyPackSchema.safeParse(p).success).toBe(true);
  });

  it("uses the right code system per pack", () => {
    expect(getPack("cdcp-2026")?.codeSystem).toBe("CDA");
    expect(getPack("sunlife-private")?.codeSystem).toBe("CDA");
    expect(getPack("us-delta-dental")?.codeSystem).toBe("CDT");
    expect(getPack("ontario-hcai-rehab")?.codeSystem).toBe("HCAI");
  });

  it("encodes CDCP 2026 windows: 60-day appeal, 12-month approval, <12mo radiograph & perio gates", () => {
    expect(cdcp.appeal.windowDays).toBe(60);
    expect(cdcp.approval.validityMonths).toBe(12);
    expect(cdcp.evidenceGates.find((g) => g.kind === "radiograph")?.maxAgeMonths).toBe(12);
    expect(cdcp.evidenceGates.find((g) => g.kind === "perio_chart_6pt")?.maxAgeMonths).toBe(12);
    expect(cdcp.copayTiers.map((t) => t.copayPercent)).toEqual([0, 40, 60]);
  });

  it("rejects a pack that requires evidence without a matching gate", () => {
    const broken = structuredClone(cdcp) as unknown as { evidenceGates: unknown[] };
    broken.evidenceGates = [];
    expect(() => _loadPacksForTest([broken])).toThrow(/no matching evidence gate/);
  });

  it("rejects a code that is both covered and excluded", () => {
    const broken = structuredClone(cdcp);
    broken.exclusions = [{ ...broken.exclusions[0], codes: ["27201"] }];
    expect(() => _loadPacksForTest([broken])).toThrow(/both a covered procedure and excluded/);
  });

  it("summarizes packs without leaking internal rule objects", () => {
    const s = summarizePack(cdcp);
    expect(s.procedureCount).toBe(cdcp.procedures.length);
    expect(s.copayTiers).toHaveLength(3);
    expect(s).not.toHaveProperty("evidenceGates");
  });
});

describe("rules engine — CDCP 2026", () => {
  it("passes a well-documented crown on tooth 46", () => {
    const r = run({
      patientAge: 50,
      procedures: [{ code: "27201", site: "46" }],
      evidence: [
        { kind: "radiograph", ageMonths: 3 },
        { kind: "perio_chart_6pt", ageMonths: 2 },
        { kind: "treatment_plan", ageMonths: 1 },
      ],
    });
    expect(r.verdict).toBe("ready");
    expect(r.readinessScore).toBe(100);
    expect(r.preauthRequired).toEqual(["27201"]);
    expect(r.items.filter((i) => i.status === "fail")).toHaveLength(0);
  });

  it("fails a stale radiograph (>= 12 months) with an exact citation", () => {
    const r = run({
      patientAge: 50,
      procedures: [{ code: "27201", site: "46" }],
      evidence: [
        { kind: "radiograph", ageMonths: 12 },
        { kind: "perio_chart_6pt", ageMonths: 2 },
        { kind: "treatment_plan", ageMonths: 1 },
      ],
    });
    const item = r.items.find((i) => i.rule === "evidence" && i.status === "fail");
    expect(item?.message).toMatch(/stale/);
    expect(item?.citation?.ref).toBe("CDCP Preauth Guide §5.2 — Radiographs");
    expect(r.verdict).toBe("needs_attention");
    expect(r.readinessScore).toBeLessThan(60);
  });

  it("fails when required evidence is missing", () => {
    const r = run({ patientAge: 50, procedures: [{ code: "27201", site: "46" }] });
    const missing = r.items.filter((i) => i.rule === "evidence" && i.status === "fail");
    expect(missing.map((m) => m.message)).toEqual([
      expect.stringMatching(/Missing radiograph/),
      expect.stringMatching(/Missing 6-point periodontal chart/),
      expect.stringMatching(/Missing treatment plan/),
    ]);
  });

  it("enforces 1 crown per tooth per 8 years", () => {
    const r = run({
      patientAge: 60,
      procedures: [{ code: "27201", site: "46" }],
      evidence: [{ kind: "radiograph", ageMonths: 1 }, { kind: "treatment_plan", ageMonths: 1 }],
      history: [{ code: "27211", site: "46", monthsAgo: 60 }],
    });
    expect(r.frequencyViolations).toHaveLength(1);
    expect(r.frequencyViolations[0]).toMatchObject({ capId: "cdcp-crown-tooth-1-8y", used: 2, max: 1 });
    expect(r.verdict).toBe("blocked");
  });

  it("allows a crown replacement once the 8-year tooth window has passed", () => {
    const r = run({
      patientAge: 60,
      procedures: [{ code: "27201", site: "46" }],
      evidence: [{ kind: "radiograph", ageMonths: 1 }, { kind: "treatment_plan", ageMonths: 1 }],
      history: [{ code: "27211", site: "46", monthsAgo: 97 }],
    });
    expect(r.frequencyViolations).toHaveLength(0);
  });

  it("enforces max 4 crowns per patient per 10 years and attributes the overflow line", () => {
    const r = run({
      patientAge: 60,
      procedures: [
        { code: "27201", site: "11" },
        { code: "27211", site: "21" },
      ],
      evidence: [{ kind: "radiograph", ageMonths: 1 }, { kind: "treatment_plan", ageMonths: 1 }],
      history: [
        { code: "27201", site: "16", monthsAgo: 10 },
        { code: "27201", site: "26", monthsAgo: 20 },
        { code: "27211", site: "36", monthsAgo: 119 },
      ],
    });
    const v = r.frequencyViolations.filter((f) => f.capId === "cdcp-crown-patient-4-10y");
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ procedureCode: "27211", site: "21", used: 5 });
  });

  it("requires a tooth/site for crowns", () => {
    const r = run({
      patientAge: 40,
      procedures: [{ code: "27201" }],
      evidence: [{ kind: "radiograph", ageMonths: 1 }, { kind: "treatment_plan", ageMonths: 1 }],
    });
    expect(r.items.some((i) => i.rule === "site_required" && i.status === "fail")).toBe(true);
  });

  it("core 25711 passes when the existing restoration is > 24 months old", () => {
    const r = run({
      patientAge: 40,
      procedures: [{ code: "25711", site: "46" }],
      evidence: [{ kind: "radiograph", ageMonths: 2 }],
      existingRestorations: [{ site: "46", ageMonths: 30 }],
    });
    expect(r.items.find((i) => i.rule === "prerequisite")?.status).toBe("pass");
  });

  it("core 25711 fails when the existing restoration is <= 24 months old", () => {
    const r = run({
      patientAge: 40,
      procedures: [{ code: "25711", site: "46" }],
      evidence: [{ kind: "radiograph", ageMonths: 2 }],
      existingRestorations: [{ site: "46", ageMonths: 24 }],
    });
    const pre = r.items.find((i) => i.rule === "prerequisite");
    expect(pre?.status).toBe("fail");
    expect(pre?.citation?.ref).toMatch(/§4\.5\.1/);
  });

  it("core 25711 warns when no existing restoration is recorded", () => {
    const r = run({
      patientAge: 40,
      procedures: [{ code: "25711", site: "46" }],
      evidence: [{ kind: "radiograph", ageMonths: 2 }],
    });
    expect(r.items.find((i) => i.rule === "prerequisite")?.status).toBe("warn");
  });

  it("extra scaling: no pre-auth needed at or below 4 units / 12 months", () => {
    const r = run({ patientAge: 30, procedures: [{ code: "43422" }], history: [{ code: "43422", monthsAgo: 3 }] });
    expect(r.preauthRequired).toEqual([]);
    expect(r.noPreauthNotices).toHaveLength(1);
    expect(r.verdict).toBe("no_preauth_needed");
  });

  it("extra scaling: pre-auth triggered beyond 4 units for age 17+", () => {
    const r = run({
      patientAge: 30,
      procedures: [{ code: "43423" }],
      evidence: [{ kind: "perio_chart_6pt", ageMonths: 2 }, { kind: "radiograph", ageMonths: 3 }],
      history: [{ code: "43422", monthsAgo: 3 }],
    });
    expect(r.preauthRequired).toEqual(["43423"]);
    expect(r.items.filter((i) => i.rule === "evidence").every((i) => i.status === "pass")).toBe(true);
    expect(r.verdict).toBe("ready");
  });

  it("extra scaling: history older than 12 months is not counted", () => {
    const r = run({ patientAge: 30, procedures: [{ code: "43423" }], history: [{ code: "43424", monthsAgo: 12 }] });
    expect(r.preauthRequired).toEqual([]);
  });

  it("extra scaling: pediatric guard — a 14-year-old requesting 2 units triggers pre-auth", () => {
    const r = run({
      patientAge: 14,
      procedures: [{ code: "43422" }],
      evidence: [{ kind: "perio_chart_6pt", ageMonths: 2 }, { kind: "radiograph", ageMonths: 2 }],
    });
    expect(r.preauthRequired).toEqual(["43422"]);
    expect(r.items.find((i) => i.rule === "preauth" && i.status === "info")?.message).toMatch(
      /exceeds the 1-unit threshold for ages 12–16/,
    );
  });

  it("extra scaling: pediatric guard — ages 0–11 have a 0.5-unit threshold", () => {
    const r = run({ patientAge: 10, procedures: [{ code: "43421" }] });
    expect(r.preauthRequired).toEqual(["43421"]);
    expect(r.noPreauthNotices).toHaveLength(0);
  });

  it("extra scaling: pediatric guard — a 16-year-old within 1 unit needs no pre-auth", () => {
    const r = run({ patientAge: 16, procedures: [{ code: "43421" }] });
    expect(r.preauthRequired).toEqual([]);
    expect(r.noPreauthNotices[0].message).toMatch(/within the 1-unit threshold for ages 12–16/);
  });

  it("extra scaling: stale perio chart fails once pre-auth is triggered", () => {
    const r = run({
      patientAge: 45,
      procedures: [{ code: "43426" }],
      evidence: [{ kind: "perio_chart_6pt", ageMonths: 13 }, { kind: "radiograph", ageMonths: 2 }],
    });
    const ev = r.items.find((i) => i.rule === "evidence");
    expect(ev?.status).toBe("fail");
    expect(ev?.message).toMatch(/6-point periodontal chart is stale/);
  });

  it("standard endo 33111 is a no-preauth pass-through", () => {
    const r = run({ patientAge: 35, procedures: [{ code: "33111", site: "36" }] });
    expect(r.verdict).toBe("no_preauth_needed");
    expect(r.readinessScore).toBe(100);
    expect(r.noPreauthNotices[0].citation.ref).toMatch(/§4\.4\.1/);
  });

  it("endo retreatment 33401 requires pre-auth and a radiograph", () => {
    const r = run({ patientAge: 35, procedures: [{ code: "33401", site: "36" }] });
    expect(r.preauthRequired).toEqual(["33401"]);
    expect(r.items.some((i) => i.rule === "evidence" && i.status === "fail")).toBe(true);
  });

  it("partial dentures 52101/53101 require radiograph, perio chart and treatment plan", () => {
    const r = run({
      patientAge: 70,
      procedures: [{ code: "53101", site: "UPPER" }],
      evidence: [
        { kind: "radiograph", ageMonths: 6 },
        { kind: "perio_chart_6pt", ageMonths: 6 },
        { kind: "treatment_plan", ageMonths: 1 },
      ],
      history: [{ code: "52101", site: "LOWER", monthsAgo: 12 }],
    });
    expect(r.items.filter((i) => i.rule === "evidence").every((i) => i.status === "pass")).toBe(true);
    expect(r.frequencyViolations).toHaveLength(0);
  });

  it("N05 implant crown is a hard exclusion: score 0, blocked, alert raised", () => {
    const r = run({ patientAge: 67, procedures: [{ code: "79601", site: "36" }] });
    expect(r.exclusionAlerts).toEqual([expect.objectContaining({ exclusionId: "N05", procedureCode: "79601" })]);
    expect(r.readinessScore).toBe(0);
    expect(r.verdict).toBe("blocked");
    expect(r.preauthRequired).toEqual([]);
  });

  it("warns on codes not present in the pack", () => {
    const r = run({ patientAge: 40, procedures: [{ code: "99999" }] });
    expect(r.items[0]).toMatchObject({ rule: "unknown_code", status: "warn" });
    expect(r.readinessScore).toBe(50);
  });

  it("resolves co-pay tier by id and by income band", () => {
    const r = run({ patientAge: 40, copayTierId: "tier-40", procedures: [{ code: "33111", site: "11" }] });
    expect(r.copay).toEqual({ tierId: "tier-40", label: expect.any(String), copayPercent: 40 });
    expect(copayTierForIncome(cdcp, 69_999)?.copayPercent).toBe(0);
    expect(copayTierForIncome(cdcp, 70_000)?.copayPercent).toBe(40);
    expect(copayTierForIncome(cdcp, 85_000)?.copayPercent).toBe(60);
    expect(copayTierForIncome(cdcp, 90_000)).toBeUndefined();
  });

  it("is deterministic: identical input yields identical output", () => {
    const input = SEED_CASES[0].input;
    expect(evaluateCase(cdcp, input)).toEqual(evaluateCase(cdcp, input));
  });

  it("throws UnknownPackError when the case targets a different pack", () => {
    expect(() => evaluateCase(cdcp, { packId: "us-delta-dental", patientAge: 30, procedures: [{ code: "D2740" }] })).toThrow(
      UnknownPackError,
    );
  });
});

describe("rules engine — other packs", () => {
  it("US pack: D4341 SRP limited to once per quadrant per 24 months", () => {
    const us = getPack("us-delta-dental") as PolicyPack;
    const r = run(
      {
        patientAge: 50,
        procedures: [{ code: "D4341", site: "UR" }],
        evidence: [{ kind: "radiograph", ageMonths: 2 }, { kind: "perio_chart_6pt", ageMonths: 2 }],
        history: [{ code: "D4341", site: "UR", monthsAgo: 18 }],
      },
      us,
    );
    expect(r.frequencyViolations[0]?.capId).toBe("us-srp-quadrant-1-24m");
  });

  it("Ontario HCAI pack: MIG block needs no OCF-18; PT-TX needs a current assessment", () => {
    const on = getPack("ontario-hcai-rehab") as PolicyPack;
    const mig = run({ patientAge: 30, procedures: [{ code: "MIG-BLOCK" }] }, on);
    expect(mig.verdict).toBe("no_preauth_needed");
    const tx = run(
      {
        patientAge: 30,
        procedures: [{ code: "PT-TX", site: "LUMBAR", quantity: 12 }],
        evidence: [{ kind: "assessment_report", ageMonths: 4 }, { kind: "treatment_plan", ageMonths: 0 }],
      },
      on,
    );
    expect(tx.items.find((i) => i.rule === "evidence" && i.status === "fail")?.message).toMatch(/assessment report is stale/i);
  });
});

describe("scoring & dates", () => {
  it("scores pass=1, warn=0.5, ignores info, caps at 59 with any fail", () => {
    const base = { id: "x", procedureCode: "1", rule: "evidence" as const, message: "" };
    expect(scoreItems([])).toBe(100);
    expect(scoreItems([{ ...base, status: "info" }])).toBe(100);
    expect(scoreItems([{ ...base, status: "pass" }, { ...base, status: "warn" }])).toBe(75);
    expect(
      scoreItems([
        { ...base, status: "pass" },
        { ...base, status: "pass" },
        { ...base, status: "pass" },
        { ...base, status: "fail" },
      ]),
    ).toBe(59);
  });

  it("computes the 60-day CDCP appeal deadline and 12-month approval expiry", () => {
    expect(appealDeadline(cdcp, "2026-11-20")).toBe("2027-01-19");
    expect(approvalExpiry(cdcp, "2026-02-28")).toBe("2027-02-28");
    expect(addMonthsIso("2027-01-31", 1)).toBe("2027-02-28");
    expect(() => appealDeadline(cdcp, "2026-02-30")).toThrow(RangeError);
  });

  it("evaluates all three seed cases with the expected verdicts", () => {
    const verdicts = SEED_CASES.map((c) => evaluateCase(cdcp, c.input).verdict);
    expect(verdicts).toEqual(["needs_attention", "ready", "blocked"]);
  });
});
