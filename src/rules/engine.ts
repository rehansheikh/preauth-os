import {
  CaseInputSchema,
  type CaseInput,
  type CaseInputRaw,
  type CopayTier,
  type EvaluationItem,
  type EvaluationResult,
  type ExclusionAlert,
  type FrequencyViolation,
  type NoPreauthNotice,
  type PolicyPack,
  type ProcedureRule,
  type Verdict,
} from "./schema";

/**
 * Deterministic policy evaluator.
 *
 * Pure function of (pack, case). No clock, randomness, network or I/O: the
 * same input always yields the same output, so results are reproducible and
 * auditable against the cited policy text.
 */


/** Scoring weights: pass = 1, warn = 0.5, fail = 0; info lines are not scored. */
const WARN_WEIGHT = 0.5;
/** Any failing check caps readiness below the "ready" band. */
const FAIL_CAP = 59;

export class UnknownPackError extends Error {
  constructor(id: string) {
    super(`Unknown policy pack: ${id}`);
    this.name = "UnknownPackError";
  }
}

export function evaluateCase(pack: PolicyPack, rawInput: CaseInputRaw | CaseInput): EvaluationResult {
  const input = CaseInputSchema.parse(rawInput);
  if (input.packId !== pack.id) throw new UnknownPackError(input.packId);

  const procByCode = new Map(pack.procedures.map((p) => [p.code, p]));
  const unitValueOf = (code: string) => procByCode.get(code)?.unitValue ?? 1;

  const items: EvaluationItem[] = [];
  const frequencyViolations: FrequencyViolation[] = [];
  const exclusionAlerts: ExclusionAlert[] = [];
  const noPreauthNotices: NoPreauthNotice[] = [];
  const preauthRequired = new Set<string>();

  let seq = 0;
  const push = (item: Omit<EvaluationItem, "id">) => {
    items.push({ ...item, id: `${item.procedureCode}:${item.site ?? "-"}:${item.rule}:${seq++}` });
  };

  input.procedures.forEach((line, lineIndex) => {
    const { code, site } = line;

    // 1. Hard exclusions short-circuit everything else.
    const exclusion = pack.exclusions.find((e) => e.codes.includes(code));
    if (exclusion) {
      exclusionAlerts.push({
        exclusionId: exclusion.id,
        procedureCode: code,
        label: exclusion.label,
        citation: exclusion.citation,
      });
      push({
        procedureCode: code,
        site,
        status: "fail",
        rule: "exclusion",
        message: `Excluded (${exclusion.id}): ${exclusion.label}. No pre-authorization pathway; consider alternative covered treatment or patient-pay.`,
        citation: exclusion.citation,
      });
      return;
    }

    // 2. Unknown codes can't be evaluated against this pack.
    const rule = procByCode.get(code);
    if (!rule) {
      push({
        procedureCode: code,
        site,
        status: "warn",
        rule: "unknown_code",
        message: `Code ${code} is not defined in ${pack.name} (${pack.codeSystem}). Verify the code and code system.`,
      });
      return;
    }

    // 3. Is pre-authorization required for this line?
    const needsPreauth = preauthNeeded(rule, input, unitValueOf);
    if (!needsPreauth.required) {
      noPreauthNotices.push({
        procedureCode: code,
        message: needsPreauth.reason,
        citation: rule.preauth.citation,
      });
      push({
        procedureCode: code,
        site,
        status: "info",
        rule: "preauth",
        message: `No pre-authorization required — ${needsPreauth.reason}`,
        citation: rule.preauth.citation,
      });
    } else {
      preauthRequired.add(code);
      push({
        procedureCode: code,
        site,
        status: "info",
        rule: "preauth",
        message: `Pre-authorization required — ${needsPreauth.reason}`,
        citation: rule.preauth.citation,
      });
    }

    // 4. Site (tooth / quadrant / region) identification.
    if (rule.requiresSite && !site) {
      push({
        procedureCode: code,
        status: "fail",
        rule: "site_required",
        message: `${rule.description} must identify a tooth / site.`,
      });
    }

    // 5. Frequency caps (apply whether or not pre-auth is needed).
    for (const cap of rule.frequencyCaps) {
      const capCodes = cap.codes ?? [code];
      if (cap.scope === "site" && !site) continue; // already flagged above
      const sameScope = (s?: string) => cap.scope === "patient" || s === site;

      const historyUnits = input.history
        .filter((h) => capCodes.includes(h.code) && h.monthsAgo < cap.windowMonths && sameScope(h.site))
        .reduce((sum, h) => sum + h.quantity * unitValueOf(h.code), 0);
      // Count lines in this request up to and including the current one, so
      // the overflow is attributed to the line that crosses the cap.
      const requestUnits = input.procedures
        .slice(0, lineIndex + 1)
        .filter((p) => capCodes.includes(p.code) && sameScope(p.site))
        .reduce((sum, p) => sum + p.quantity * unitValueOf(p.code), 0);
      const used = historyUnits + requestUnits;

      if (used > cap.max) {
        frequencyViolations.push({
          capId: cap.id,
          procedureCode: code,
          site,
          max: cap.max,
          windowMonths: cap.windowMonths,
          used,
          citation: cap.citation,
        });
        push({
          procedureCode: code,
          site,
          status: "fail",
          rule: "frequency",
          message: `Frequency limit exceeded: ${used} of max ${cap.max} ${cap.scope === "site" ? `on site ${site}` : "per patient"} in ${formatWindow(cap.windowMonths)}.`,
          citation: cap.citation,
        });
      } else {
        push({
          procedureCode: code,
          site,
          status: "pass",
          rule: "frequency",
          message: `Within frequency limit: ${used} of max ${cap.max} ${cap.scope === "site" ? `on site ${site}` : "per patient"} in ${formatWindow(cap.windowMonths)}.`,
          citation: cap.citation,
        });
      }
    }

    // 6. Prerequisites.
    for (const pre of rule.prerequisites) {
      if (pre.type === "min_patient_age") {
        const ok = input.patientAge >= pre.minAge;
        push({
          procedureCode: code,
          site,
          status: ok ? "pass" : "fail",
          rule: "prerequisite",
          message: ok
            ? `Patient age meets minimum of ${pre.minAge}.`
            : `Patient age ${input.patientAge} is below the minimum of ${pre.minAge}.`,
          citation: pre.citation,
        });
      } else if (pre.type === "existing_restoration_min_age") {
        if (!site) continue;
        const resto = input.existingRestorations.find((r) => r.site === site);
        if (!resto) {
          push({
            procedureCode: code,
            site,
            status: "warn",
            rule: "prerequisite",
            message: `No existing restoration recorded on site ${site}; the payer requires one older than ${pre.minMonths} months.`,
            citation: pre.citation,
          });
        } else if (resto.ageMonths > pre.minMonths) {
          push({
            procedureCode: code,
            site,
            status: "pass",
            rule: "prerequisite",
            message: `Existing restoration on site ${site} is ${resto.ageMonths} months old (> ${pre.minMonths} required).`,
            citation: pre.citation,
          });
        } else {
          push({
            procedureCode: code,
            site,
            status: "fail",
            rule: "prerequisite",
            message: `Existing restoration on site ${site} is only ${resto.ageMonths} months old; must be more than ${pre.minMonths} months.`,
            citation: pre.citation,
          });
        }
      }
    }

    // 7. Evidence recency gates — only relevant when a submission is needed.
    if (needsPreauth.required) {
      for (const kind of rule.requiredEvidence) {
        const gate = pack.evidenceGates.find((g) => g.kind === kind);
        if (!gate) continue; // prevented by schema refinement
        const candidates = input.evidence.filter(
          (e) => e.kind === kind && (!e.site || !site || e.site === site),
        );
        const freshest = candidates.reduce<(typeof candidates)[number] | undefined>(
          (best, e) => (best === undefined || e.ageMonths < best.ageMonths ? e : best),
          undefined,
        );
        const label = EVIDENCE_LABELS[kind];
        if (!freshest) {
          push({
            procedureCode: code,
            site,
            status: "fail",
            rule: "evidence",
            evidenceKind: kind,
            message: `Missing ${label} (must be < ${gate.maxAgeMonths} months old).`,
            citation: gate.citation,
          });
        } else if (freshest.ageMonths < gate.maxAgeMonths) {
          push({
            procedureCode: code,
            site,
            status: "pass",
            rule: "evidence",
            evidenceKind: kind,
            message: `${capitalize(label)} is ${freshest.ageMonths} months old (< ${gate.maxAgeMonths} required).`,
            citation: gate.citation,
          });
        } else {
          push({
            procedureCode: code,
            site,
            status: "fail",
            rule: "evidence",
            evidenceKind: kind,
            message: `${capitalize(label)} is stale: ${freshest.ageMonths} months old, must be < ${gate.maxAgeMonths} months.`,
            citation: gate.citation,
          });
        }
      }
    }
  });

  const readinessScore = scoreItems(items);
  const verdict = deriveVerdict(items, preauthRequired.size);

  let copay: EvaluationResult["copay"];
  if (input.copayTierId) {
    const tier = pack.copayTiers.find((t) => t.id === input.copayTierId);
    if (tier) copay = { tierId: tier.id, label: tier.label, copayPercent: tier.copayPercent };
  }

  return {
    packId: pack.id,
    packVersion: pack.version,
    codeSystem: pack.codeSystem,
    readinessScore,
    verdict,
    items,
    preauthRequired: [...preauthRequired],
    frequencyViolations,
    exclusionAlerts,
    noPreauthNotices,
    copay,
    approvalValidityMonths: pack.approval.validityMonths,
    appealWindowDays: pack.appeal.windowDays,
  };
}

function preauthNeeded(
  rule: ProcedureRule,
  input: CaseInput,
  unitValueOf: (code: string) => number,
): { required: boolean; reason: string } {
  const t = rule.preauth;
  switch (t.type) {
    case "always":
      return { required: true, reason: t.citation.text };
    case "never":
      return { required: false, reason: t.citation.text };
    case "units_exceed": {
      // Age-tiered threshold (e.g. pediatric vs adult scaling) wins over the
      // base threshold; appliesFromAge is ignored when a tier matches.
      const tier = t.ageTiers?.find(
        (x) => input.patientAge >= x.minAge && (x.maxAge === undefined || input.patientAge <= x.maxAge),
      );
      if (!tier && t.appliesFromAge !== undefined && input.patientAge < t.appliesFromAge) {
        return {
          required: false,
          reason: `unit threshold applies only from age ${t.appliesFromAge}; patient is ${input.patientAge}.`,
        };
      }
      const threshold = tier?.threshold ?? t.threshold;
      const tierLabel = tier
        ? ` for ages ${tier.maxAge === undefined ? `${tier.minAge}+` : `${tier.minAge}–${tier.maxAge}`}`
        : "";
      const historyUnits = input.history
        .filter((h) => t.codes.includes(h.code) && h.monthsAgo < t.windowMonths)
        .reduce((s, h) => s + h.quantity * unitValueOf(h.code), 0);
      const requestUnits = input.procedures
        .filter((p) => t.codes.includes(p.code))
        .reduce((s, p) => s + p.quantity * unitValueOf(p.code), 0);
      const total = historyUnits + requestUnits;
      return total > threshold
        ? {
            required: true,
            reason: `${total} units in ${formatWindow(t.windowMonths)} exceeds the ${threshold}-unit threshold${tierLabel}.`,
          }
        : {
            required: false,
            reason: `${total} units in ${formatWindow(t.windowMonths)} is within the ${threshold}-unit threshold${tierLabel}.`,
          };
    }
  }
}

export function scoreItems(items: readonly EvaluationItem[]): number {
  const scored = items.filter((i) => i.status !== "info");
  if (scored.length === 0) return 100;
  const pass = scored.filter((i) => i.status === "pass").length;
  const warn = scored.filter((i) => i.status === "warn").length;
  const hasFail = scored.some((i) => i.status === "fail");
  if (items.some((i) => i.rule === "exclusion")) return 0;
  const raw = Math.round((100 * (pass + WARN_WEIGHT * warn)) / scored.length);
  return Math.max(0, Math.min(100, hasFail ? Math.min(raw, FAIL_CAP) : raw));
}

function deriveVerdict(items: readonly EvaluationItem[], preauthCount: number): Verdict {
  const blocking = items.some(
    (i) => i.status === "fail" && (i.rule === "exclusion" || i.rule === "frequency"),
  );
  if (blocking) return "blocked";
  if (items.some((i) => i.status === "fail" || i.status === "warn")) return "needs_attention";
  if (preauthCount === 0) return "no_preauth_needed";
  return "ready";
}

// ---------------------------------------------------------------------------
// Helpers for windows, co-pay and deadlines
// ---------------------------------------------------------------------------

export function copayTierForIncome(pack: PolicyPack, income: number): CopayTier | undefined {
  return pack.copayTiers.find(
    (t) =>
      t.incomeMin !== undefined &&
      t.incomeMax !== undefined &&
      income >= t.incomeMin &&
      income < t.incomeMax,
  );
}

/** Adds whole days to an ISO date (YYYY-MM-DD), in UTC. */
export function addDaysIso(isoDate: string, days: number): string {
  const d = parseIsoDate(isoDate);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Adds calendar months to an ISO date, clamping to month end (Jan 31 + 1mo = Feb 28/29). */
export function addMonthsIso(isoDate: string, months: number): string {
  const d = parseIsoDate(isoDate);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d.toISOString().slice(0, 10);
}

export function appealDeadline(pack: PolicyPack, decisionDate: string): string {
  return addDaysIso(decisionDate, pack.appeal.windowDays);
}

export function approvalExpiry(pack: PolicyPack, decisionDate: string): string {
  return addMonthsIso(decisionDate, pack.approval.validityMonths);
}

function parseIsoDate(isoDate: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) throw new RangeError(`Invalid ISO date: ${isoDate}`);
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== isoDate) {
    throw new RangeError(`Invalid ISO date: ${isoDate}`);
  }
  return d;
}

function formatWindow(months: number): string {
  if (months >= 600) return "a lifetime";
  if (months % 12 === 0) return `${months / 12} year${months === 12 ? "" : "s"}`;
  return `${months} months`;
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const EVIDENCE_LABELS: Record<CaseInput["evidence"][number]["kind"], string> = {
  radiograph: "radiograph",
  perio_chart_6pt: "6-point periodontal chart",
  intraoral_photo: "intraoral photo",
  treatment_plan: "treatment plan",
  clinical_narrative: "clinical narrative",
  assessment_report: "assessment report",
  referral: "referral",
};
