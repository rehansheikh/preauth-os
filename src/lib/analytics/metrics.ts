import { evaluateCase } from "@/rules/engine";
import { getPack } from "@/rules/packs";
import type { StoredCase } from "@/lib/storage/adapter";
import {
  DENIAL_DRIVER_LABELS,
  dsoKpis,
  type Clinic,
} from "@/lib/dso/network";

/**
 * Live single-clinic analytics over the browser-local Pre-Auth Pipeline.
 *
 * Pure and deterministic. Zero-PHI by construction: only de-identified
 * StoredCase fields are read — notes are never touched, and rule-level detail
 * is recomputed by re-running the deterministic engine on the stored
 * (already de-identified) case inputs.
 *
 * Rule 8 separation: these functions operate exclusively on LIVE local
 * records. Illustrative DSO benchmark numbers live in `src/lib/dso/network.ts`
 * and are only ever compared side-by-side (never blended) in one number.
 */

/** Demo starter cases share this id prefix — excluded from live analytics by default. */
export const SEED_ID_PREFIX = "pipeline-seed-";

export function isSeedCase(record: StoredCase): boolean {
  return record.id.startsWith(SEED_ID_PREFIX);
}

export interface LiveFilter {
  /** Include the fictional demo starter cases (badged in the UI when true). */
  includeSeeds?: boolean;
}

export function liveCases(records: readonly StoredCase[], filter: LiveFilter = {}): StoredCase[] {
  return records.filter((r) => filter.includeSeeds || !isSeedCase(r));
}

// ---------------------------------------------------------------------------
// Outcome funnel & first-pass approval rate
// ---------------------------------------------------------------------------

export interface OutcomeFunnel {
  counts: Record<StoredCase["status"], number>;
  total: number;
  /** Approved / (approved + denied). Null until at least one decision exists. */
  firstPassApprovalRate: number | null;
}

export function outcomeFunnel(records: readonly StoredCase[]): OutcomeFunnel {
  const counts: Record<StoredCase["status"], number> = {
    draft: 0,
    ready: 0,
    submitted: 0,
    approved: 0,
    denied: 0,
  };
  for (const r of records) counts[r.status] += 1;
  const decided = counts.approved + counts.denied;
  return {
    counts,
    total: records.length,
    firstPassApprovalRate: decided === 0 ? null : Math.round((counts.approved / decided) * 100),
  };
}

// ---------------------------------------------------------------------------
// Denial drivers (re-lint every open case with the deterministic engine)
// ---------------------------------------------------------------------------

export interface DenialDriverCount {
  code: string;
  label: string;
  count: number;
}

function driverLabel(code: string): string {
  return DENIAL_DRIVER_LABELS[code] ?? `Other (${code})`;
}

/**
 * Exact live denial-driver Pareto:
 * - denied cases contribute their recorded denial code;
 * - open cases (draft/ready/submitted) contribute every current rule-engine
 *   failure: hard exclusions (N05), frequency violations (FREQ-CAP), and
 *   missing/stale required evidence (RAD-MISS / RAD-STALE / PERIO-MISS).
 */
export function liveDenialDrivers(records: readonly StoredCase[]): DenialDriverCount[] {
  const counts = new Map<string, number>();
  const bump = (code: string) => counts.set(code, (counts.get(code) ?? 0) + 1);

  for (const r of records) {
    if (r.status === "denied" && r.denialCode) {
      bump(r.denialCode);
      continue;
    }
    if (r.status === "approved") continue;
    const pack = getPack(r.input.packId);
    if (!pack) continue;
    const ev = evaluateCase(pack, r.input);
    for (const alert of ev.exclusionAlerts) bump(alert.exclusionId);
    if (ev.frequencyViolations.length > 0) bump("FREQ-CAP");
    for (const item of ev.items) {
      if (item.rule !== "evidence" || item.status !== "fail") continue;
      if (item.evidenceKind === "radiograph") {
        bump(item.message.includes("stale") ? "RAD-STALE" : "RAD-MISS");
      } else if (item.evidenceKind === "perio_chart_6pt") {
        bump("PERIO-MISS");
      }
    }
  }

  return [...counts.entries()]
    .map(([code, count]) => ({ code, label: driverLabel(code), count }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

/** Plain-English process fixes keyed by the top denial drivers. */
const DRIVER_ACTIONS: Record<string, string> = {
  "RAD-MISS": "Capture a pre-op radiograph at treatment-plan time for every crown / denture / perio case.",
  "RAD-STALE": "Re-take radiographs older than 12 months before submitting — the engine flags them as stale.",
  "PERIO-MISS": "Attach a full-mouth 6-point periodontal chart to every perio and prosthodontic pre-auth.",
  N05: "Flag implant cases as excluded at the consult and present covered alternatives up front.",
  "FREQ-CAP": "Check the patient's frequency history in the Readiness Studio before booking the service.",
};

/** Recommended actions derived from the top denial drivers (max 3). */
export function recommendedActions(drivers: readonly DenialDriverCount[]): string[] {
  return drivers
    .slice(0, 3)
    .map((d) => DRIVER_ACTIONS[d.code])
    .filter((a): a is string => a !== undefined);
}

// ---------------------------------------------------------------------------
// Cycle time (statusHistory first, submittedAt→decisionDate fallback)
// ---------------------------------------------------------------------------

function daysBetween(aIso: string, bIso: string): number {
  const a = new Date(aIso).getTime();
  const b = new Date(bIso).getTime();
  return Math.round((b - a) / 86_400_000);
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * Submitted→decision days for one case: prefers the timestamped
 * statusHistory trail (submitted entry → approved/denied entry), falling
 * back to the date-only submittedAt → decisionDate fields.
 */
export function cycleTimeDays(record: StoredCase): number | null {
  const history = record.statusHistory ?? [];
  const submittedIdx = history.findIndex((h) => h.status === "submitted");
  if (submittedIdx !== -1) {
    const decided = history.slice(submittedIdx + 1).find((h) => h.status === "approved" || h.status === "denied");
    if (decided) {
      const days = daysBetween(history[submittedIdx].at, decided.at);
      if (days >= 0) return days;
    }
  }
  if (record.submittedAt && record.decisionDate) {
    const days = daysBetween(`${record.submittedAt}T00:00:00.000Z`, `${record.decisionDate}T00:00:00.000Z`);
    if (days >= 0) return days;
  }
  return null;
}

/** Median submitted→decision days across decided cases. */
export function medianCycleTimeDays(records: readonly StoredCase[]): number | null {
  const durations = records
    .filter((r) => r.status === "approved" || r.status === "denied")
    .map(cycleTimeDays)
    .filter((d): d is number => d !== null);
  return median(durations);
}

/** Median days spent in each stage, from recorded statusHistory transitions. */
export function medianStageDurations(
  records: readonly StoredCase[],
): { status: StoredCase["status"]; days: number }[] {
  const byStage = new Map<StoredCase["status"], number[]>();
  for (const r of records) {
    const history = r.statusHistory ?? [];
    for (let i = 1; i < history.length; i++) {
      const days = daysBetween(history[i - 1].at, history[i].at);
      if (days < 0) continue;
      const stage = history[i - 1].status;
      byStage.set(stage, [...(byStage.get(stage) ?? []), days]);
    }
  }
  return [...byStage.entries()]
    .map(([status, durations]) => ({ status, days: median(durations) }))
    .filter((s): s is { status: StoredCase["status"]; days: number } => s.days !== null)
    .sort((a, b) => b.days - a.days);
}

// ---------------------------------------------------------------------------
// Weekly Dollars at Risk vs Recovered
// ---------------------------------------------------------------------------

/** Monday-anchored ISO week start for a YYYY-MM-DD date. */
export function weekStartIso(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  const daysSinceMonday = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - daysSinceMonday);
  return d.toISOString().slice(0, 10);
}

export interface DollarsTrendPoint {
  /** Week start (Monday), YYYY-MM-DD. */
  weekStart: string;
  /** Non-approved cases submitted that week. */
  atRiskCad: number;
  /** Approved cases decided that week. */
  recoveredCad: number;
}

export function dollarsTrendByWeek(records: readonly StoredCase[]): DollarsTrendPoint[] {
  const buckets = new Map<string, DollarsTrendPoint>();
  const bucket = (weekStart: string) => {
    const existing = buckets.get(weekStart);
    if (existing) return existing;
    const point = { weekStart, atRiskCad: 0, recoveredCad: 0 };
    buckets.set(weekStart, point);
    return point;
  };
  for (const r of records) {
    if (r.status !== "approved" && r.submittedAt) {
      bucket(weekStartIso(r.submittedAt)).atRiskCad += r.estimatedValueCad;
    }
    if (r.status === "approved" && r.decisionDate) {
      bucket(weekStartIso(r.decisionDate)).recoveredCad += r.estimatedValueCad;
    }
  }
  return [...buckets.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
}

// ---------------------------------------------------------------------------
// Evidence-freshness compliance (leading indicator on open cases)
// ---------------------------------------------------------------------------

export interface EvidenceCompliance {
  openCount: number;
  compliantCount: number;
  /** % of open cases with zero evidence gaps. Null when nothing is open. */
  percent: number | null;
}

export function evidenceCompliance(records: readonly StoredCase[]): EvidenceCompliance {
  const open = records.filter((r) => r.status === "draft" || r.status === "ready" || r.status === "submitted");
  let compliant = 0;
  for (const r of open) {
    const pack = getPack(r.input.packId);
    if (!pack) continue;
    const ev = evaluateCase(pack, r.input);
    if (!ev.items.some((i) => i.rule === "evidence" && i.status === "fail")) compliant += 1;
  }
  return {
    openCount: open.length,
    compliantCount: compliant,
    percent: open.length === 0 ? null : Math.round((compliant / open.length) * 100),
  };
}

// ---------------------------------------------------------------------------
// Side-by-side benchmark comparison (Rule 8: never blended in one number)
// ---------------------------------------------------------------------------

export interface BenchmarkRow {
  metric: string;
  /** Live value from this browser's pipeline. */
  mine: string;
  /** Illustrative network value (fictional dataset). */
  network: string;
}

export function compareWithNetwork(
  live: { firstPassApprovalRate: number | null; avgReadiness: number; urgentDeadlines: number },
  networkClinics: readonly Clinic[],
): BenchmarkRow[] {
  const net = dsoKpis(networkClinics);
  return [
    {
      metric: "First-pass approval rate",
      mine: live.firstPassApprovalRate === null ? "—" : `${live.firstPassApprovalRate}%`,
      network: `${net.firstPassAfter}%`,
    },
    {
      metric: "Average readiness score",
      mine: `${live.avgReadiness}/100`,
      network: `${net.readinessScore}/100`,
    },
    {
      metric: "Open appeal / urgent deadlines",
      mine: String(live.urgentDeadlines),
      network: String(net.appealDeadlines),
    },
  ];
}
