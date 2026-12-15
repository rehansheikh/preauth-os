import { addDaysIso, addMonthsIso, evaluateCase } from "@/rules/engine";
import { getPack } from "@/rules/packs";
import { ILLUSTRATIVE_FEE_GUIDES } from "@/lib/copay-calculator";
import { daysRemaining } from "@/lib/ui/appeal-utils";
import type { KeyValueStore, StorageAdapter, StoredCase } from "@/lib/storage/adapter";
import type { CaseInput, PolicyPack } from "@/rules/schema";

/**
 * Pipeline tracker domain logic. Everything here is pure and deterministic;
 * the component only renders. Stored cases are de-identified by contract:
 * tokens in notes, no patient names/DOBs/member IDs.
 */

const PACK_SHORT_LABELS: Record<string, string> = {
  "cdcp-2026": "CDCP",
  "sunlife-private": "Sun Life",
  "us-delta-dental": "US PPO",
  "ontario-hcai-rehab": "HCAI",
};

export function packShortLabel(packId: string): string {
  return PACK_SHORT_LABELS[packId] ?? packId;
}

/** De-identified title, e.g. "Case #104 — Crown, porcelain fused to metal · 46 (CDCP)". */
export function deidentifiedTitle(caseInput: CaseInput, pack: PolicyPack, seq: number): string {
  const first = caseInput.procedures[0];
  const description =
    pack.procedures.find((p) => p.code === first?.code)?.description ??
    first?.code ??
    "case";
  const site = first?.site ? ` · ${first.site}` : "";
  return `Case #${seq} — ${description}${site} (${packShortLabel(pack.id)})`.slice(0, 120);
}

/** Illustrative clinic-fee estimate for the case (falls back to 0). */
export function estimatedValueCadFor(caseInput: CaseInput): number {
  return caseInput.procedures.reduce((sum, p) => {
    const row = ILLUSTRATIVE_FEE_GUIDES.find((r) => r.code === p.code);
    return sum + (row?.clinicFee ?? 0) * p.quantity;
  }, 0);
}

// ---------------------------------------------------------------------------
// Countdowns
// ---------------------------------------------------------------------------

/** Days left on an approved case's approval validity (per pack months). */
export function validityDaysRemaining(record: StoredCase, todayIso: string): number | null {
  if (record.status !== "approved" || !record.decisionDate || !record.packId) return null;
  const pack = getPack(record.packId);
  if (!pack) return null;
  return daysRemaining(addMonthsIso(record.decisionDate, pack.approval.validityMonths), todayIso);
}

/** Days left to file a reconsideration on a denied case. */
export function appealDaysRemaining(record: StoredCase, todayIso: string): number | null {
  if (record.status !== "denied" || !record.decisionDate || !record.packId) return null;
  const pack = getPack(record.packId);
  if (!pack) return null;
  return daysRemaining(addDaysIso(record.decisionDate, pack.appeal.windowDays), todayIso);
}

/** The most urgent live deadline on a case (validity or appeal), if any. */
export function urgentDeadlineDays(record: StoredCase, todayIso: string): number | null {
  const candidates = [validityDaysRemaining(record, todayIso), appealDaysRemaining(record, todayIso)].filter(
    (d): d is number => d !== null,
  );
  return candidates.length > 0 ? Math.min(...candidates) : null;
}

// ---------------------------------------------------------------------------
// Status lifecycle
// ---------------------------------------------------------------------------

export function nextStatuses(status: StoredCase["status"]): StoredCase["status"][] {
  switch (status) {
    case "draft":
      return ["ready"];
    case "ready":
      return ["submitted"];
    case "submitted":
      return ["approved", "denied"];
    default:
      return [];
  }
}

/**
 * Returns a copy of the record with the new status appended to its
 * statusHistory trail (de-identified: status + ISO datetime only).
 */
export function withStatusHistory(
  record: StoredCase,
  status: StoredCase["status"],
  atIso: string,
): StoredCase {
  return {
    ...record,
    status,
    updatedAt: atIso,
    statusHistory: [...(record.statusHistory ?? []), { status, at: atIso }],
  };
}

export const STATUS_LABELS: Record<StoredCase["status"], string> = {
  draft: "Draft",
  ready: "Ready",
  submitted: "Submitted",
  approved: "Approved",
  denied: "Denied",
};

// ---------------------------------------------------------------------------
// KPIs
// ---------------------------------------------------------------------------

export interface PipelineKpis {
  dollarsAtRisk: number;
  approvedRecovered: number;
  urgentDeadlines: number;
  avgReadiness: number;
}

export function readinessScoreFor(record: StoredCase): number | null {
  const pack = getPack(record.input.packId);
  if (!pack) return null;
  return evaluateCase(pack, record.input).readinessScore;
}

export function pipelineKpis(records: readonly StoredCase[], todayIso: string): PipelineKpis {
  const atRisk = records
    .filter((r) => r.status !== "approved")
    .reduce((s, r) => s + r.estimatedValueCad, 0);
  const recovered = records
    .filter((r) => r.status === "approved")
    .reduce((s, r) => s + r.estimatedValueCad, 0);
  const urgent = records.filter((r) => {
    const d = urgentDeadlineDays(r, todayIso);
    return d !== null && d >= 0 && d < 15;
  }).length;
  const scores = records.map(readinessScoreFor).filter((s): s is number => s !== null);
  return {
    dollarsAtRisk: Math.round(atRisk),
    approvedRecovered: Math.round(recovered),
    urgentDeadlines: urgent,
    avgReadiness: scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0,
  };
}

// ---------------------------------------------------------------------------
// Synthetic starter pipeline (fictional, de-identified)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// One-time demo seeding (persisted via a flag in the same KeyValueStore the
// cases live in, so tab switches and Studio-first saves behave consistently)
// ---------------------------------------------------------------------------

export const PIPELINE_INIT_FLAG_KEY = "preauthos:pipeline:init";
export type PipelineInitFlag = "seeded" | "cleared";

type PipelineStore = Pick<StorageAdapter, "list" | "save" | "clear">;

/**
 * Seeds the 4 demo starter cases exactly once per browser: only when the
 * init flag is absent AND no cases exist yet. "cleared" means the user
 * removed all local data — demo cases are never resurrected automatically.
 */
export async function ensurePipelineSeeded(
  adapter: PipelineStore,
  store?: KeyValueStore,
): Promise<void> {
  const flag = store?.getItem(PIPELINE_INIT_FLAG_KEY) ?? null;
  if (flag !== null) return; // "seeded" (done once) or "cleared" (stay empty)
  if ((await adapter.list()).length === 0) {
    for (const seed of PIPELINE_SEEDS) await adapter.save(seed);
  }
  store?.setItem(PIPELINE_INIT_FLAG_KEY, "seeded");
}

/** "Reset Demo Pipeline": wipe, restore the 4 seeds, re-arm the flag. */
export async function resetDemoPipeline(
  adapter: PipelineStore,
  store?: KeyValueStore,
): Promise<void> {
  await adapter.clear();
  for (const seed of PIPELINE_SEEDS) await adapter.save(seed);
  store?.setItem(PIPELINE_INIT_FLAG_KEY, "seeded");
}

/** "Clear All Local Data": wipe and remember the user's choice. */
export async function clearPipelineData(
  adapter: PipelineStore,
  store?: KeyValueStore,
): Promise<void> {
  await adapter.clear();
  store?.setItem(PIPELINE_INIT_FLAG_KEY, "cleared");
}

const T0 = "2026-10-01T14:00:00.000Z";

export const PIPELINE_SEEDS: readonly StoredCase[] = [
  {
    id: "pipeline-seed-101",
    title: "Case #101 — Crown, porcelain fused to metal · 46 (CDCP)",
    createdAt: T0,
    updatedAt: T0,
    input: {
      packId: "cdcp-2026",
      patientAge: 52,
      copayTierId: "tier-40",
      procedures: [{ code: "27211", site: "46", quantity: 1 }],
      evidence: [
        { kind: "radiograph", ageMonths: 2, site: "46" },
        { kind: "perio_chart_6pt", ageMonths: 2 },
        { kind: "treatment_plan", ageMonths: 1 },
      ],
      history: [{ code: "27211", site: "46", monthsAgo: 108, quantity: 1 }],
      existingRestorations: [{ site: "46", ageMonths: 108 }],
    },
    notes: "",
    status: "ready",
    statusHistory: [],
    estimatedValueCad: 1420,
    packId: "cdcp-2026",
  },
  {
    id: "pipeline-seed-102",
    title: "Case #102 — Scaling, 4 units (CDCP)",
    createdAt: "2026-11-20T15:30:00.000Z",
    updatedAt: "2026-12-10T16:00:00.000Z",
    input: {
      packId: "cdcp-2026",
      patientAge: 44,
      copayTierId: "tier-0",
      procedures: [{ code: "43424", quantity: 1 }],
      evidence: [
        { kind: "perio_chart_6pt", ageMonths: 2 },
        { kind: "radiograph", ageMonths: 3 },
      ],
      history: [{ code: "43424", monthsAgo: 5, quantity: 1 }],
      existingRestorations: [],
    },
    notes: "",
    status: "submitted",
    statusHistory: [],
    estimatedValueCad: 510,
    submittedAt: "2026-12-10",
    payerRef: "SBX-1A2B3C4D",
    packId: "cdcp-2026",
  },
  {
    id: "pipeline-seed-103",
    title: "Case #103 — Partial denture, cast metal framework · UPPER (CDCP)",
    createdAt: "2026-08-18T10:00:00.000Z",
    updatedAt: "2026-09-16T11:00:00.000Z",
    input: {
      packId: "cdcp-2026",
      patientAge: 68,
      copayTierId: "tier-60",
      procedures: [{ code: "53101", site: "UPPER", quantity: 1 }],
      evidence: [
        { kind: "radiograph", ageMonths: 4 },
        { kind: "perio_chart_6pt", ageMonths: 4 },
        { kind: "treatment_plan", ageMonths: 2 },
      ],
      history: [],
      existingRestorations: [],
    },
    notes: "",
    status: "approved",
    statusHistory: [],
    estimatedValueCad: 1890,
    submittedAt: "2026-08-20",
    decisionDate: "2026-09-15",
    payerRef: "SBX-9F8E7D6C",
    packId: "cdcp-2026",
  },
  {
    id: "pipeline-seed-104",
    title: "Case #104 — Implant-supported crown · 36 — N05 (CDCP)",
    createdAt: "2026-10-18T09:00:00.000Z",
    updatedAt: "2026-10-21T09:30:00.000Z",
    input: {
      packId: "cdcp-2026",
      patientAge: 67,
      copayTierId: "tier-60",
      procedures: [{ code: "79601", site: "36", quantity: 1 }],
      evidence: [{ kind: "radiograph", ageMonths: 1, site: "36" }],
      history: [],
      existingRestorations: [],
    },
    notes: "",
    status: "denied",
    statusHistory: [],
    estimatedValueCad: 1650,
    submittedAt: "2026-10-18",
    decisionDate: "2026-10-20",
    denialCode: "N05",
    payerRef: "SBX-4E5F6A7B",
    packId: "cdcp-2026",
  },
];
