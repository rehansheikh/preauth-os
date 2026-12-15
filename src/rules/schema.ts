import { z } from "zod";

/**
 * PolicyPack schema — the pluggable, data-only description of a payer's
 * pre-authorization rules. Packs are JSON files validated at load time, so a
 * malformed pack fails fast instead of producing wrong guidance.
 *
 * All rule values shipped in this repo are ILLUSTRATIVE and must be verified
 * against the payer's current published guide before clinical/billing use.
 */

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/** Procedure code systems supported by the engine. */
export const CodeSystemSchema = z.enum([
  "CDA", // Canadian Dental Association USC&LS
  "CDT", // ADA Current Dental Terminology (US)
  "HCAI", // Ontario Health Claims for Auto Insurance (OCF forms)
]);
export type CodeSystem = z.infer<typeof CodeSystemSchema>;

/** Kinds of supporting documentation a submission may need. */
export const EvidenceKindSchema = z.enum([
  "radiograph",
  "perio_chart_6pt",
  "intraoral_photo",
  "treatment_plan",
  "clinical_narrative",
  "assessment_report",
  "referral",
]);
export type EvidenceKind = z.infer<typeof EvidenceKindSchema>;

/** An exact pointer back into the payer's source document. */
export const CitationSchema = z.object({
  /** e.g. "CDCP 2026 Benefits Grid §4.2" */
  ref: z.string().min(1),
  /** Short paraphrase of the rule being cited. */
  text: z.string().min(1),
});
export type Citation = z.infer<typeof CitationSchema>;

const codeRegex = /^[A-Z0-9][A-Z0-9-]{1,15}$/;
export const ProcedureCodeSchema = z.string().regex(codeRegex, "Invalid procedure code");

// ---------------------------------------------------------------------------
// Rule building blocks
// ---------------------------------------------------------------------------

/**
 * A recency gate: evidence of `kind` must be newer than `maxAgeMonths`
 * (strictly less than) at the time of submission.
 */
export const EvidenceGateSchema = z.object({
  kind: EvidenceKindSchema,
  maxAgeMonths: z.number().int().positive(),
  citation: CitationSchema,
});
export type EvidenceGate = z.infer<typeof EvidenceGateSchema>;

/**
 * A frequency cap: at most `max` units of `codes` within `windowMonths`,
 * counted per patient or per site (tooth / quadrant / body region).
 * If `codes` is omitted it defaults to the owning procedure's code.
 */
export const FrequencyCapSchema = z.object({
  id: z.string().min(1),
  scope: z.enum(["patient", "site"]),
  max: z.number().int().positive(),
  windowMonths: z.number().int().positive(),
  codes: z.array(ProcedureCodeSchema).min(1).optional(),
  citation: CitationSchema,
});
export type FrequencyCap = z.infer<typeof FrequencyCapSchema>;

/**
 * An age band overriding the base `units_exceed` threshold.
 * `maxAge` omitted means "this age and up". Fractions (e.g. 0.5) are allowed
 * for pediatric thresholds.
 */
export const AgeTierSchema = z
  .object({
    minAge: z.number().int().min(0).max(120),
    maxAge: z.number().int().min(0).max(120).optional(),
    threshold: z.number().nonnegative(),
    citation: CitationSchema.optional(),
  })
  .refine((t) => t.maxAge === undefined || t.maxAge >= t.minAge, {
    message: "age tier maxAge must be >= minAge",
  });
export type AgeTier = z.infer<typeof AgeTierSchema>;

/**
 * Pre-authorization trigger.
 * - `always`: every claim line needs pre-auth.
 * - `never`: pass-through, no pre-auth needed.
 * - `units_exceed`: pre-auth is needed once the units of `codes` in the
 *   trailing `windowMonths` (history + this request) exceed `threshold`.
 *   `appliesFromAge` optionally restricts the base threshold to patients of
 *   that age or older; `ageTiers` (preferred) overrides the threshold per
 *   age band, e.g. pediatric vs adult scaling limits.
 */
export const PreauthTriggerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("always"), citation: CitationSchema }),
  z.object({ type: z.literal("never"), citation: CitationSchema }),
  z.object({
    type: z.literal("units_exceed"),
    threshold: z.number().int().nonnegative(),
    windowMonths: z.number().int().positive(),
    codes: z.array(ProcedureCodeSchema).min(1),
    appliesFromAge: z.number().int().nonnegative().optional(),
    ageTiers: z.array(AgeTierSchema).min(1).optional(),
    citation: CitationSchema,
  }),
]);
export type PreauthTrigger = z.infer<typeof PreauthTriggerSchema>;

/** Prerequisites that must hold before a procedure is eligible. */
export const PrerequisiteSchema = z.discriminatedUnion("type", [
  z.object({
    /** An existing restoration on the same site must be older than `minMonths`. */
    type: z.literal("existing_restoration_min_age"),
    minMonths: z.number().int().positive(),
    citation: CitationSchema,
  }),
  z.object({
    type: z.literal("min_patient_age"),
    minAge: z.number().int().nonnegative(),
    citation: CitationSchema,
  }),
]);
export type Prerequisite = z.infer<typeof PrerequisiteSchema>;

export const ProcedureRuleSchema = z.object({
  code: ProcedureCodeSchema,
  description: z.string().min(1),
  category: z.enum([
    "diagnostic",
    "preventive",
    "restorative",
    "endodontic",
    "periodontal",
    "prosthodontic",
    "surgical",
    "rehabilitation",
    "assessment",
  ]),
  /** Units this code represents (e.g. CDA scaling 43423 = 3 units). Default 1. */
  unitValue: z.number().int().positive().default(1),
  /** Whether the claim line must identify a tooth / quadrant / region. */
  requiresSite: z.boolean().default(false),
  preauth: PreauthTriggerSchema,
  /** Evidence required when pre-auth is needed (looked up in `evidenceGates`). */
  requiredEvidence: z.array(EvidenceKindSchema).default([]),
  frequencyCaps: z.array(FrequencyCapSchema).default([]),
  prerequisites: z.array(PrerequisiteSchema).default([]),
});
export type ProcedureRule = z.infer<typeof ProcedureRuleSchema>;

/** A hard exclusion: never covered, no pre-auth path. */
export const ExclusionSchema = z.object({
  /** Payer denial / exclusion code, e.g. "N05". */
  id: z.string().min(1),
  label: z.string().min(1),
  codes: z.array(ProcedureCodeSchema).min(1),
  citation: CitationSchema,
});
export type Exclusion = z.infer<typeof ExclusionSchema>;

/** Patient cost-share tier (e.g. CDCP income-based co-pay). */
export const CopayTierSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  copayPercent: z.number().min(0).max(100),
  /** Optional adjusted family net income band (inclusive min, exclusive max). */
  incomeMin: z.number().nonnegative().optional(),
  incomeMax: z.number().positive().optional(),
  citation: CitationSchema,
});
export type CopayTier = z.infer<typeof CopayTierSchema>;

// ---------------------------------------------------------------------------
// Pack
// ---------------------------------------------------------------------------

export const PolicyPackSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    name: z.string().min(1),
    version: z.string().min(1),
    effectiveDate: z.iso.date(),
    status: z.enum(["primary", "secondary", "experimental"]),
    illustrative: z.literal(true),
    payer: z.object({
      name: z.string().min(1),
      program: z.string().min(1),
      type: z.enum(["public", "private", "auto_insurance"]),
      country: z.enum(["CA", "US"]),
      region: z.string().optional(),
      submissionForm: z.string().optional(),
    }),
    codeSystem: CodeSystemSchema,
    source: z.object({
      title: z.string().min(1),
      url: z.url().optional(),
      note: z.string().min(1),
    }),
    appeal: z.object({ windowDays: z.number().int().positive(), citation: CitationSchema }),
    approval: z.object({ validityMonths: z.number().int().positive(), citation: CitationSchema }),
    evidenceGates: z.array(EvidenceGateSchema),
    copayTiers: z.array(CopayTierSchema).min(1),
    procedures: z.array(ProcedureRuleSchema).min(1),
    exclusions: z.array(ExclusionSchema).default([]),
  })
  .superRefine((pack, ctx) => {
    const codes = new Set<string>();
    for (const p of pack.procedures) {
      if (codes.has(p.code)) {
        ctx.addIssue({ code: "custom", message: `Duplicate procedure code ${p.code}` });
      }
      codes.add(p.code);
      for (const kind of p.requiredEvidence) {
        if (!pack.evidenceGates.some((g) => g.kind === kind)) {
          ctx.addIssue({
            code: "custom",
            message: `Procedure ${p.code} requires evidence "${kind}" with no matching evidence gate`,
          });
        }
      }
    }
    for (const ex of pack.exclusions) {
      for (const c of ex.codes) {
        if (codes.has(c)) {
          ctx.addIssue({
            code: "custom",
            message: `Code ${c} is both a covered procedure and excluded (${ex.id})`,
          });
        }
      }
    }
  });
export type PolicyPack = z.infer<typeof PolicyPackSchema>;
export type PolicyPackInput = z.input<typeof PolicyPackSchema>;

// ---------------------------------------------------------------------------
// Case input (what the engine evaluates). De-identified by construction:
// ages and relative months only, never names, IDs or calendar dates.
// ---------------------------------------------------------------------------

const siteSchema = z.string().regex(/^[A-Za-z0-9-]{1,12}$/, "Invalid site");

export const CaseInputSchema = z.object({
  packId: z.string().regex(/^[a-z0-9-]+$/),
  patientAge: z.number().int().min(0).max(120),
  copayTierId: z.string().max(40).optional(),
  procedures: z
    .array(
      z.object({
        code: ProcedureCodeSchema,
        site: siteSchema.optional(),
        quantity: z.number().int().positive().max(50).default(1),
      }),
    )
    .min(1)
    .max(30),
  evidence: z
    .array(
      z.object({
        kind: EvidenceKindSchema,
        ageMonths: z.number().min(0).max(600),
        site: siteSchema.optional(),
      }),
    )
    .max(50)
    .default([]),
  history: z
    .array(
      z.object({
        code: ProcedureCodeSchema,
        site: siteSchema.optional(),
        monthsAgo: z.number().min(0).max(600),
        quantity: z.number().int().positive().max(50).default(1),
      }),
    )
    .max(200)
    .default([]),
  existingRestorations: z
    .array(z.object({ site: siteSchema, ageMonths: z.number().min(0).max(600) }))
    .max(64)
    .default([]),
});
export type CaseInput = z.infer<typeof CaseInputSchema>;
export type CaseInputRaw = z.input<typeof CaseInputSchema>;

// ---------------------------------------------------------------------------
// Engine output
// ---------------------------------------------------------------------------

export type ItemStatus = "pass" | "warn" | "fail" | "info";

export interface EvaluationItem {
  id: string;
  procedureCode: string;
  site?: string;
  status: ItemStatus;
  rule:
    | "exclusion"
    | "unknown_code"
    | "preauth"
    | "site_required"
    | "evidence"
    | "frequency"
    | "prerequisite";
  message: string;
  citation?: Citation;
  /** Set on `rule: "evidence"` items: which evidence kind the check is about. */
  evidenceKind?: EvidenceKind;
}

export interface FrequencyViolation {
  capId: string;
  procedureCode: string;
  site?: string;
  max: number;
  windowMonths: number;
  /** Units used in window, including this request. */
  used: number;
  citation: Citation;
}

export interface ExclusionAlert {
  exclusionId: string;
  procedureCode: string;
  label: string;
  citation: Citation;
}

export interface NoPreauthNotice {
  procedureCode: string;
  message: string;
  citation: Citation;
}

export type Verdict = "ready" | "needs_attention" | "blocked" | "no_preauth_needed";

export interface EvaluationResult {
  packId: string;
  packVersion: string;
  codeSystem: CodeSystem;
  readinessScore: number;
  verdict: Verdict;
  items: EvaluationItem[];
  preauthRequired: string[];
  frequencyViolations: FrequencyViolation[];
  exclusionAlerts: ExclusionAlert[];
  noPreauthNotices: NoPreauthNotice[];
  copay?: { tierId: string; label: string; copayPercent: number };
  approvalValidityMonths: number;
  appealWindowDays: number;
}
