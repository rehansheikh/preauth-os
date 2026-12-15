import type { EvidenceKind } from "@/rules/schema";

/**
 * One-click evidence gap fixes: given a failing evidence check, set the
 * freshest possible age (1 month) for that evidence kind so the user can
 * watch the readiness score jump from red to green.
 */

export const FRESH_AGE_MONTHS = 1;

export interface EvidenceAges {
  [kind: string]: number | null | undefined;
}

export function applyEvidenceFix(ages: EvidenceAges, kind: EvidenceKind): EvidenceAges {
  return { ...ages, [kind]: FRESH_AGE_MONTHS };
}

const KIND_LABELS: Record<EvidenceKind, string> = {
  radiograph: "radiograph",
  perio_chart_6pt: "6-pt perio chart",
  intraoral_photo: "intraoral photo",
  treatment_plan: "treatment plan",
  clinical_narrative: "clinical narrative",
  assessment_report: "assessment report",
  referral: "referral",
};

export function fixLabel(kind: EvidenceKind): string {
  return `Set ${KIND_LABELS[kind]} to ${FRESH_AGE_MONTHS} mo`;
}
