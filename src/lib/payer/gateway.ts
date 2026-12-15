import { z } from "zod";
import type { CaseInput, EvaluationResult, PolicyPack } from "@/rules/schema";

/**
 * Swappable payer gateway adapter + deterministic wire-format serializers.
 *
 * IMPORTANT: `SandboxPayerGateway` is a SIMULATOR. It never contacts any
 * insurer. Every payload and acknowledgement is clearly marked
 * `simulated: true`. Real integration would implement PayerGatewayAdapter
 * against a certified clearinghouse (CDAnet/TELUS, X12 gateway, HCAI).
 *
 * Wire payloads contain ONLY de-identified / tokenized fields — placeholder
 * tokens like [PATIENT_NAME] or [CDCP_ID], never raw PHI.
 */

export type WireFormat = "cdanet-v4" | "x12-278" | "ocf-18";

// ---------------------------------------------------------------------------
// Zod schemas for the structured wire payloads
// ---------------------------------------------------------------------------

const TOKEN = z.string().min(1).max(64);

export const CDAnetJsonSchema = z.object({
  format: z.literal("cdanet-v4"),
  version: z.literal("04"),
  transactionCode: z.literal("03"),
  carrierName: z.string().min(1),
  carrierCode: z.string().min(1),
  planNumber: z.string().regex(/^\d{7}$/),
  providerIdToken: TOKEN,
  patientIdToken: TOKEN,
  patientNameToken: TOKEN,
  patientDobToken: TOKEN,
  procedures: z
    .array(
      z.object({
        cdaCode: z.string().regex(/^\d{5}$/, "CDA procedure codes are 5 digits"),
        fdiTooth: z.string().regex(/^\d{2}$/).optional(),
        surfaceOrArch: z.string().max(6).optional(),
        units: z.number().int().positive(),
      }),
    )
    .min(1),
  attachmentCount: z.number().int().nonnegative(),
  clinicalNotesTokenized: z.string().max(4000),
});
export type CDAnetJson = z.infer<typeof CDAnetJsonSchema>;

export const X12278JsonSchema = z.object({
  format: z.literal("x12-278"),
  transactionSetIdentifier: z.literal("278"),
  controlNumber: z.string().regex(/^\d{9}$/),
  payerId: z.string().min(1),
  providerNpiToken: TOKEN,
  subscriberIdToken: TOKEN,
  subscriberNameToken: TOKEN,
  services: z
    .array(
      z.object({
        cdtCode: z.string().regex(/^D\d{4}$/, "CDT codes are D + 4 digits"),
        toothOrQuadrant: z.string().max(6).optional(),
        quantity: z.number().int().positive(),
      }),
    )
    .min(1),
  attachmentCount: z.number().int().nonnegative(),
  clinicalNotesTokenized: z.string().max(4000),
});
export type X12278Json = z.infer<typeof X12278JsonSchema>;

export const Ocf18JsonSchema = z.object({
  format: z.literal("ocf-18"),
  formType: z.literal("OCF-18"),
  insurerName: z.string().min(1),
  claimNumberToken: TOKEN,
  patientNameToken: TOKEN,
  goodsAndServices: z
    .array(
      z.object({
        code: z.string().min(1).max(16),
        description: z.string().min(1),
        units: z.number().int().positive(),
        bodyRegion: z.string().max(12).optional(),
      }),
    )
    .min(1),
  totalUnits: z.number().int().nonnegative(),
  attachmentCount: z.number().int().nonnegative(),
  clinicalNotesTokenized: z.string().max(4000),
});
export type Ocf18Json = z.infer<typeof Ocf18JsonSchema>;

export interface WirePayload {
  format: WireFormat;
  simulated: true;
  /** "03" (CDAnet predetermination), "278" (X12), "OCF-18" (HCAI). */
  transactionCode: string;
  /** Structured, Zod-validated payload (de-identified tokens only). */
  json: CDAnetJson | X12278Json | Ocf18Json;
  /** Human-readable fixed-field / segment preview. */
  segmentPreview: string;
  zeroPhi: true;
}

// ---------------------------------------------------------------------------
// Pack → wire routing (carrier / plan / payer ids)
// ---------------------------------------------------------------------------

interface WireRoute {
  format: WireFormat;
  carrierName: string;
  carrierCode: string;
  planNumber: string;
  payerId: string;
}

const WIRE_ROUTES: Record<string, WireRoute> = {
  "cdcp-2026": {
    format: "cdanet-v4",
    carrierName: "Sun Life (CDCP administrator)",
    carrierCode: "SLF",
    planNumber: "3333333",
    payerId: "CDCP",
  },
  "sunlife-private": {
    format: "cdanet-v4",
    carrierName: "Sun Life (illustrative group plan)",
    carrierCode: "SLF",
    planNumber: "7777777",
    payerId: "SLF-GRP",
  },
  "us-delta-dental": {
    format: "x12-278",
    carrierName: "US commercial dental PPO (illustrative)",
    carrierCode: "USPPO",
    planNumber: "0000000",
    payerId: "SBXPPO",
  },
  "ontario-hcai-rehab": {
    format: "ocf-18",
    carrierName: "Ontario auto insurer (illustrative)",
    carrierCode: "HCAI",
    planNumber: "0000000",
    payerId: "HCAI",
  },
};

const FDA_TOOTH_OR_ARCH = /^(\d{2}|UR|UL|LR|LL|UPPER|LOWER)$/i;

export interface BuildWireOptions {
  attachmentCount?: number;
  /** Already-tokenized clinical notes (e.g. from scrubPhi). */
  tokenizedNotes?: string;
  /** Deterministic X12 control number override (defaults to a stable value). */
  controlNumber?: string;
}

/** Deterministic 32-bit FNV-1a hash → 8 uppercase hex chars. */
export function stableHash(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).toUpperCase().padStart(8, "0");
}

/** Deterministic 9-digit X12 control number derived from the payload body. */
function controlNumberFor(seed: string): string {
  return String(parseInt(stableHash(seed), 16) % 1_000_000_000).padStart(9, "0");
}

function splitSite(site: string | undefined): { fdiTooth?: string; surfaceOrArch?: string } {
  if (!site) return {};
  if (/^\d{2}$/.test(site)) return { fdiTooth: site };
  if (FDA_TOOTH_OR_ARCH.test(site)) return { surfaceOrArch: site.toUpperCase() };
  return { surfaceOrArch: site.slice(0, 6).toUpperCase() };
}

/**
 * Builds the deterministic wire payload for the active case and pack.
 * Route: CDA packs → CDAnet v4 Transaction 03; CDT pack → X12 278; HCAI → OCF-18.
 */
export function buildWirePayload(
  pack: PolicyPack,
  caseInput: CaseInput,
  evaluation: EvaluationResult,
  opts: BuildWireOptions = {},
): WirePayload {
  const route = WIRE_ROUTES[pack.id];
  if (!route) throw new Error(`No wire route configured for pack ${pack.id}`);
  const attachmentCount = opts.attachmentCount ?? 0;
  const notes = (opts.tokenizedNotes ?? "").slice(0, 4000);

  if (route.format === "cdanet-v4") {
    const json: CDAnetJson = CDAnetJsonSchema.parse({
      format: "cdanet-v4",
      version: "04",
      transactionCode: "03",
      carrierName: route.carrierName,
      carrierCode: route.carrierCode,
      planNumber: route.planNumber,
      providerIdToken: "[PROVIDER_ID]",
      patientIdToken: "[CDCP_ID]",
      patientNameToken: "[PATIENT_NAME]",
      patientDobToken: "[DOB]",
      procedures: caseInput.procedures.map((p) => {
        const site = splitSite(p.site);
        return {
          cdaCode: p.code,
          ...(site.fdiTooth ? { fdiTooth: site.fdiTooth } : {}),
          ...(site.surfaceOrArch ? { surfaceOrArch: site.surfaceOrArch } : {}),
          units: p.quantity,
        };
      }),
      attachmentCount,
      clinicalNotesTokenized: notes,
    });
    const segments = [
      "CDANET v4 PREVIEW — SIMULATED, NOT A LIVE TRANSMISSION",
      `CDANET*04*03*${json.planNumber}*${json.carrierCode}*${json.providerIdToken}`,
      `PAT*${json.patientIdToken}*${json.patientNameToken}*${json.patientDobToken}`,
      ...json.procedures.map(
        (p) => `SVC*${p.cdaCode}*${p.fdiTooth ?? ""}*${p.surfaceOrArch ?? ""}*${p.units}`,
      ),
      `ATT*${json.attachmentCount}`,
      "EOT",
    ];
    return {
      format: "cdanet-v4",
      simulated: true,
      transactionCode: "03",
      json,
      segmentPreview: segments.join("\n"),
      zeroPhi: true,
    };
  }

  if (route.format === "x12-278") {
    const seed = `${pack.id}:${caseInput.procedures.map((p) => `${p.code}@${p.site ?? ""}x${p.quantity}`).join(",")}`;
    const controlNumber = opts.controlNumber ?? controlNumberFor(seed);
    const json: X12278Json = X12278JsonSchema.parse({
      format: "x12-278",
      transactionSetIdentifier: "278",
      controlNumber,
      payerId: route.payerId,
      providerNpiToken: "[PROVIDER_NPI]",
      subscriberIdToken: "[MEMBER_ID]",
      subscriberNameToken: "[PATIENT_NAME]",
      services: caseInput.procedures.map((p) => ({
        cdtCode: p.code,
        ...(p.site ? { toothOrQuadrant: p.site.slice(0, 6).toUpperCase() } : {}),
        quantity: p.quantity,
      })),
      attachmentCount,
      clinicalNotesTokenized: notes,
    });
    const segments = [
      "X12 278 PREVIEW — SIMULATED, NOT A LIVE TRANSMISSION",
      `ST*278*${json.controlNumber}`,
      `BHT*0022*01*SBX${stableHash(seed)}*[SUBMISSION_DATE]*1200*CH`,
      "HL*1**20*1",
      `NM1*PR*2*SANDBOX PAYER*****PI*${json.payerId}`,
      `NM1*1P*1*${json.providerNpiToken}****XX*${json.providerNpiToken}`,
      `NM1*IL*1*${json.subscriberNameToken}****MI*${json.subscriberIdToken}`,
      `TRN*1*SBX${stableHash(seed)}*${json.payerId}`,
      ...json.services.map(
        (s, i) => `SV1*HC:${s.cdtCode}${s.toothOrQuadrant ? `:${s.toothOrQuadrant}` : ""}*${s.quantity}***${i + 1}`,
      ),
      `PWK*OZ*EL*${json.attachmentCount}**AC`,
      `SE*${8 + json.services.length + 2}*${json.controlNumber}`,
    ];
    return {
      format: "x12-278",
      simulated: true,
      transactionCode: "278",
      json,
      segmentPreview: segments.join("\n"),
      zeroPhi: true,
    };
  }

  // OCF-18 (HCAI)
  const json: Ocf18Json = Ocf18JsonSchema.parse({
    format: "ocf-18",
    formType: "OCF-18",
    insurerName: route.carrierName,
    claimNumberToken: "[CLAIM_NUMBER]",
    patientNameToken: "[PATIENT_NAME]",
    goodsAndServices: caseInput.procedures.map((p) => ({
      code: p.code,
      description: pack.procedures.find((r) => r.code === p.code)?.description ?? p.code,
      units: p.quantity,
      ...(p.site ? { bodyRegion: p.site.slice(0, 12).toUpperCase() } : {}),
    })),
    totalUnits: caseInput.procedures.reduce((s, p) => s + p.quantity, 0),
    attachmentCount,
    clinicalNotesTokenized: notes,
  });
  const segments = [
    "HCAI OCF-18 PREVIEW — SIMULATED, NOT A LIVE TRANSMISSION",
    "FORM*OCF-18",
    `INS*${json.insurerName}`,
    `CLAIM*${json.claimNumberToken}`,
    `PAT*${json.patientNameToken}`,
    ...json.goodsAndServices.map(
      (g) => `GXS*${g.code}*${g.bodyRegion ?? ""}*${g.units}`,
    ),
    `ATT*${json.attachmentCount}`,
    "EOT",
  ];
  return {
    format: "ocf-18",
    simulated: true,
    transactionCode: "OCF-18",
    json,
    segmentPreview: segments.join("\n"),
    zeroPhi: true,
  };
}

// ---------------------------------------------------------------------------
// Gateway adapter + sandbox simulator
// ---------------------------------------------------------------------------

export type SandboxStatus = "approved" | "pending_review" | "rejected";

export interface SubmitInput {
  pack: PolicyPack;
  caseInput: CaseInput;
  evaluation: EvaluationResult;
  attachmentCount?: number;
  tokenizedNotes?: string;
}

export interface PredeterminationAck {
  simulated: true;
  /** CDAnet EOB response code ("23") for Canadian dental; format ack otherwise. */
  transactionCode: string;
  referenceId: string;
  status: SandboxStatus;
  denialCode?: string;
  message: string;
  decisionDate: string;
  /** Only present when approved: decision date + pack approval validity. */
  approvalValidUntil?: string;
  appealWindowDays: number;
  latencyMs: number;
  responsePreview: string;
}

export interface StatusResult {
  referenceId: string;
  found: boolean;
  status?: SandboxStatus;
}

export interface PayerGatewayAdapter {
  readonly simulated: boolean;
  buildWirePayload(
    pack: PolicyPack,
    caseInput: CaseInput,
    evaluation: EvaluationResult,
    opts?: BuildWireOptions,
  ): WirePayload;
  submitPredetermination(input: SubmitInput): Promise<PredeterminationAck>;
  checkStatus(referenceId: string): Promise<StatusResult>;
}

/**
 * Deterministic sandbox adjudication derived purely from the rule engine:
 *   blocked → rejected (carries the exclusion code, e.g. N05)
 *   score === 100 → approved
 *   otherwise → pending_review
 */
export function deriveSandboxStatus(evaluation: EvaluationResult): {
  status: SandboxStatus;
  denialCode?: string;
} {
  if (evaluation.verdict === "blocked") {
    return {
      status: "rejected",
      denialCode: evaluation.exclusionAlerts[0]?.exclusionId ?? "FREQ-LIMIT",
    };
  }
  if (evaluation.readinessScore === 100) return { status: "approved" };
  return { status: "pending_review" };
}

function addMonths(date: Date, months: number): Date {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

export interface SandboxOptions {
  now?: () => Date;
}

export class SandboxPayerGateway implements PayerGatewayAdapter {
  readonly simulated = true as const;
  private readonly now: () => Date;
  private readonly submissions = new Map<string, PredeterminationAck>();

  constructor(opts: SandboxOptions = {}) {
    this.now = opts.now ?? (() => new Date());
  }

  buildWirePayload(
    pack: PolicyPack,
    caseInput: CaseInput,
    evaluation: EvaluationResult,
    opts?: BuildWireOptions,
  ): WirePayload {
    return buildWirePayload(pack, caseInput, evaluation, opts);
  }

  async submitPredetermination(input: SubmitInput): Promise<PredeterminationAck> {
    const t0 = performance.now();
    const payload = this.buildWirePayload(input.pack, input.caseInput, input.evaluation, {
      attachmentCount: input.attachmentCount,
      tokenizedNotes: input.tokenizedNotes,
    });
    const { status, denialCode } = deriveSandboxStatus(input.evaluation);
    // Deterministic reference: same payload → same reference ID.
    const referenceId = `SBX-${stableHash(payload.segmentPreview)}`;
    const decisionDate = this.now().toISOString().slice(0, 10);
    const isCdanet = payload.format === "cdanet-v4";
    const transactionCode = isCdanet ? "23" : payload.transactionCode;
    const approvalValidUntil =
      status === "approved"
        ? addMonths(new Date(`${decisionDate}T00:00:00Z`), input.pack.approval.validityMonths)
            .toISOString()
            .slice(0, 10)
        : undefined;

    const message =
      status === "approved"
        ? "Simulated approval — all policy checks passed."
        : status === "rejected"
          ? `Simulated rejection${denialCode ? ` (${denialCode})` : ""} — blocked by a hard exclusion or frequency limit.`
          : "Simulated pending review — documentation gaps or warnings remain.";

    const responsePreview = isCdanet
      ? [
          "CDANET v4 EOB PREVIEW — SIMULATED",
          `CDANET*04*23*${(payload.json as CDAnetJson).planNumber}*${referenceId}*${status.toUpperCase()}`,
          `MSG*${message}`,
          "EOT",
        ].join("\n")
      : [
          `${payload.format.toUpperCase()} ACK PREVIEW — SIMULATED`,
          `ACK*${payload.transactionCode}*${referenceId}*${status.toUpperCase()}`,
          `MSG*${message}`,
        ].join("\n");

    const ack: PredeterminationAck = {
      simulated: true,
      transactionCode,
      referenceId,
      status,
      ...(denialCode ? { denialCode } : {}),
      message,
      decisionDate,
      ...(approvalValidUntil ? { approvalValidUntil } : {}),
      appealWindowDays: input.pack.appeal.windowDays,
      latencyMs: Math.round((performance.now() - t0) * 100) / 100,
      responsePreview,
    };
    this.submissions.set(referenceId, ack);
    return ack;
  }

  async checkStatus(referenceId: string): Promise<StatusResult> {
    const ack = this.submissions.get(referenceId);
    return ack
      ? { referenceId, found: true, status: ack.status }
      : { referenceId, found: false };
  }
}
