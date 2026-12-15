import { describe, expect, it } from "vitest";
import {
  buildWirePayload,
  CDAnetJsonSchema,
  deriveSandboxStatus,
  Ocf18JsonSchema,
  SandboxPayerGateway,
  stableHash,
  X12278JsonSchema,
} from "@/lib/payer/gateway";
import { evaluateCase } from "@/rules/engine";
import { getPack } from "@/rules/packs";
import { containsRawPhi } from "@/lib/phi-scrubber";
import type { CaseInput, EvaluationResult, PolicyPack } from "@/rules/schema";

const cdcp = getPack("cdcp-2026") as PolicyPack;
const sunlife = getPack("sunlife-private") as PolicyPack;
const us = getPack("us-delta-dental") as PolicyPack;
const hcai = getPack("ontario-hcai-rehab") as PolicyPack;

function evaluate(pack: PolicyPack, input: CaseInput): EvaluationResult {
  return evaluateCase(pack, input);
}

const crownCase: CaseInput = {
  packId: "cdcp-2026",
  patientAge: 52,
  copayTierId: "tier-40",
  procedures: [
    { code: "25711", site: "46", quantity: 1 },
    { code: "27211", site: "46", quantity: 1 },
  ],
  evidence: [
    { kind: "radiograph", ageMonths: 3, site: "46" },
    { kind: "perio_chart_6pt", ageMonths: 2 },
    { kind: "treatment_plan", ageMonths: 1 },
  ],
  history: [{ code: "27211", site: "46", monthsAgo: 108, quantity: 1 }],
  existingRestorations: [{ site: "46", ageMonths: 108 }],
};

const usCase: CaseInput = {
  packId: "us-delta-dental",
  patientAge: 50,
  procedures: [{ code: "D2740", site: "30", quantity: 1 }],
  evidence: [{ kind: "radiograph", ageMonths: 2 }],
  history: [],
  existingRestorations: [],
};

const hcaiCase: CaseInput = {
  packId: "ontario-hcai-rehab",
  patientAge: 34,
  procedures: [{ code: "PT-TX", site: "LUMBAR", quantity: 12 }],
  evidence: [
    { kind: "assessment_report", ageMonths: 1 },
    { kind: "treatment_plan", ageMonths: 0 },
  ],
  history: [],
  existingRestorations: [],
};

const implantCase: CaseInput = {
  packId: "cdcp-2026",
  patientAge: 67,
  procedures: [{ code: "79601", site: "36", quantity: 1 }],
  evidence: [{ kind: "radiograph", ageMonths: 1, site: "36" }],
  history: [],
  existingRestorations: [],
};

const tokenizedNotes = "Patient [PATIENT_NAME], ID [CDCP_ID], DOB [DOB] — pain on biting at 46.";

describe("wire serializers", () => {
  it("serializes CDCP 2026 to CDAnet v4 Transaction 03 with Plan 3333333", () => {
    const payload = buildWirePayload(cdcp, crownCase, evaluate(cdcp, crownCase), {
      attachmentCount: 2,
      tokenizedNotes,
    });
    expect(payload.format).toBe("cdanet-v4");
    expect(payload.simulated).toBe(true);
    expect(payload.transactionCode).toBe("03");
    expect(() => CDAnetJsonSchema.parse(payload.json)).not.toThrow();
    const json = CDAnetJsonSchema.parse(payload.json);
    expect(json.version).toBe("04");
    expect(json.planNumber).toBe("3333333");
    expect(json.carrierName).toMatch(/Sun Life/);
    expect(json.procedures.map((p) => p.cdaCode)).toEqual(["25711", "27211"]);
    expect(json.procedures.every((p) => p.fdiTooth === "46")).toBe(true);
    expect(json.attachmentCount).toBe(2);
    // Segment preview carries the fixed-field essentials.
    expect(payload.segmentPreview).toContain("CDANET*04*03*3333333*SLF*");
    expect(payload.segmentPreview).toContain("SVC*27211*46**1");
    expect(payload.segmentPreview).toContain("ATT*2");
    expect(payload.segmentPreview).toContain("SIMULATED");
  });

  it("routes sunlife-private through CDAnet with its own plan number", () => {
    const input = { ...crownCase, packId: "sunlife-private" };
    const payload = buildWirePayload(sunlife, input, evaluate(sunlife, input), {});
    expect(payload.format).toBe("cdanet-v4");
    expect(CDAnetJsonSchema.parse(payload.json).planNumber).toBe("7777777");
    expect(payload.segmentPreview).toContain("7777777");
  });

  it("serializes the US pack to X12 278 with CDT service lines", () => {
    const payload = buildWirePayload(us, usCase, evaluate(us, usCase), {
      attachmentCount: 1,
      tokenizedNotes,
    });
    expect(payload.format).toBe("x12-278");
    expect(() => X12278JsonSchema.parse(payload.json)).not.toThrow();
    const json = X12278JsonSchema.parse(payload.json);
    expect(json.transactionSetIdentifier).toBe("278");
    expect(json.controlNumber).toMatch(/^\d{9}$/);
    expect(json.services[0]).toMatchObject({ cdtCode: "D2740", toothOrQuadrant: "30", quantity: 1 });
    expect(payload.segmentPreview).toContain("ST*278*");
    expect(payload.segmentPreview).toContain("SV1*HC:D2740:30*1");
    expect(payload.segmentPreview).toContain("SIMULATED");
  });

  it("serializes the Ontario HCAI pack to an OCF-18 payload", () => {
    const payload = buildWirePayload(hcai, hcaiCase, evaluate(hcai, hcaiCase), {
      tokenizedNotes,
    });
    expect(payload.format).toBe("ocf-18");
    expect(() => Ocf18JsonSchema.parse(payload.json)).not.toThrow();
    const json = Ocf18JsonSchema.parse(payload.json);
    expect(json.formType).toBe("OCF-18");
    expect(json.goodsAndServices[0]).toMatchObject({ code: "PT-TX", units: 12, bodyRegion: "LUMBAR" });
    expect(json.totalUnits).toBe(12);
    expect(payload.segmentPreview).toContain("FORM*OCF-18");
    expect(payload.segmentPreview).toContain("GXS*PT-TX*LUMBAR*12");
  });

  it("keeps every wire payload and segment preview Zero-PHI", () => {
    const cases: [PolicyPack, CaseInput][] = [
      [cdcp, crownCase],
      [sunlife, { ...crownCase, packId: "sunlife-private" }],
      [us, usCase],
      [hcai, hcaiCase],
    ];
    for (const [pack, input] of cases) {
      const payload = buildWirePayload(pack, input, evaluate(pack, input), {
        attachmentCount: 3,
        tokenizedNotes,
      });
      expect(containsRawPhi(JSON.stringify(payload.json))).toBe(false);
      expect(containsRawPhi(payload.segmentPreview)).toBe(false);
      expect(JSON.stringify(payload.json)).not.toMatch(/Jordan|Avery|12345678901/);
      expect(payload.zeroPhi).toBe(true);
    }
  });

  it("rejects tampered payloads against the Zod validators", () => {
    const payload = buildWirePayload(cdcp, crownCase, evaluate(cdcp, crownCase), {});
    const bad = { ...(payload.json as object), planNumber: "12" };
    expect(() => CDAnetJsonSchema.parse(bad)).toThrow();
    const badCdt = { ...(buildWirePayload(us, usCase, evaluate(us, usCase), {}).json as object), services: [{ cdtCode: "27211", quantity: 1 }] };
    expect(() => X12278JsonSchema.parse(badCdt)).toThrow();
  });

  it("is deterministic: identical input produces identical payloads", () => {
    const a = buildWirePayload(cdcp, crownCase, evaluate(cdcp, crownCase), { attachmentCount: 2 });
    const b = buildWirePayload(cdcp, crownCase, evaluate(cdcp, crownCase), { attachmentCount: 2 });
    expect(a.segmentPreview).toBe(b.segmentPreview);
    expect(a.json).toEqual(b.json);
  });
});

describe("SandboxPayerGateway", () => {
  const now = () => new Date("2026-12-15T10:00:00Z");
  const gateway = () => new SandboxPayerGateway({ now });

  const submit = (pack: PolicyPack, input: CaseInput) =>
    gateway().submitPredetermination({ pack, caseInput: input, evaluation: evaluate(pack, input), tokenizedNotes });

  it("approves when every check passes (score 100)", async () => {
    const ack = await submit(cdcp, crownCase);
    expect(ack.simulated).toBe(true);
    expect(ack.status).toBe("approved");
    expect(ack.transactionCode).toBe("23"); // CDAnet EOB response
    expect(ack.referenceId).toMatch(/^SBX-[0-9A-F]{8}$/);
    expect(ack.approvalValidUntil).toBe("2027-12-15"); // decision + 12 months
    expect(ack.appealWindowDays).toBe(60);
    expect(ack.responsePreview).toContain("CDANET*04*23*3333333*");
  });

  it("pends review when documentation gaps remain", async () => {
    const pending: CaseInput = { ...crownCase, evidence: crownCase.evidence.slice(0, 1) };
    const ack = await submit(cdcp, pending);
    expect(ack.status).toBe("pending_review");
    expect(ack.approvalValidUntil).toBeUndefined();
  });

  it("rejects blocked cases with the N05 exclusion code", async () => {
    const ack = await submit(cdcp, implantCase);
    expect(ack.status).toBe("rejected");
    expect(ack.denialCode).toBe("N05");
    expect(ack.message).toMatch(/N05/);
  });

  it("derives status deterministically from the evaluation", () => {
    expect(deriveSandboxStatus(evaluate(cdcp, crownCase)).status).toBe("approved");
    expect(deriveSandboxStatus(evaluate(cdcp, implantCase))).toEqual({ status: "rejected", denialCode: "N05" });
    expect(deriveSandboxStatus(evaluate(cdcp, { ...crownCase, evidence: [] })).status).toBe("pending_review");
  });

  it("assigns the same reference ID for the same payload and different IDs for different payloads", async () => {
    const g = gateway();
    const first = await g.submitPredetermination({ pack: cdcp, caseInput: crownCase, evaluation: evaluate(cdcp, crownCase) });
    const again = await g.submitPredetermination({ pack: cdcp, caseInput: crownCase, evaluation: evaluate(cdcp, crownCase) });
    const other = await g.submitPredetermination({ pack: cdcp, caseInput: implantCase, evaluation: evaluate(cdcp, implantCase) });
    expect(again.referenceId).toBe(first.referenceId);
    expect(other.referenceId).not.toBe(first.referenceId);
    expect(stableHash("x")).not.toBe(stableHash("y"));
  });

  it("checkStatus returns the recorded status and reports unknown references", async () => {
    const g = gateway();
    const ack = await g.submitPredetermination({ pack: us, caseInput: usCase, evaluation: evaluate(us, usCase) });
    const found = await g.checkStatus(ack.referenceId);
    expect(found).toMatchObject({ referenceId: ack.referenceId, found: true, status: "approved" });
    const missing = await g.checkStatus("SBX-DEADBEEF");
    expect(missing).toEqual({ referenceId: "SBX-DEADBEEF", found: false });
  });

  it("reports a measured, non-negative latency and never claims live connectivity", async () => {
    const ack = await submit(hcai, hcaiCase);
    expect(ack.latencyMs).toBeGreaterThanOrEqual(0);
    expect(ack.transactionCode).toBe("OCF-18"); // non-CDAnet ack code
    expect(ack.simulated).toBe(true);
    expect(ack.responsePreview).toContain("SIMULATED");
  });
});
