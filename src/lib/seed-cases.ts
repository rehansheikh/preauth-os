import type { CaseInputRaw } from "@/rules/schema";

/**
 * Fictional demo cases. Every name, ID, phone number and address below is
 * invented for demonstration. Raw notes intentionally contain fake
 * identifiers so the client-side scrubber has something to redact.
 */

export interface SeedCase {
  id: string;
  title: string;
  summary: string;
  input: CaseInputRaw;
  /** Raw (pre-scrub) notes with FICTIONAL identifiers. */
  rawNotes: string;
  /** FICTIONAL patient identifiers for the demo PHI fields. */
  patient: { name: string; dob: string; memberId: string; phone: string; postal: string };
  appeal?: { denialReason: string; denialCode?: string; decisionDate: string };
}

export const SEED_CASES: readonly SeedCase[] = [
  {
    id: "demo-crown-46",
    title: "Failing crown — tooth 46",
    summary:
      "Fractured, recurrently decayed crown on 46 placed 9 years ago. Needs a core and a new crown; radiograph is 14 months old (stale) and no periodontal chart is on file.",
    input: {
      packId: "cdcp-2026",
      patientAge: 52,
      copayTierId: "tier-40",
      procedures: [
        { code: "25711", site: "46" },
        { code: "27211", site: "46" },
      ],
      evidence: [
        { kind: "radiograph", ageMonths: 14, site: "46" },
        { kind: "treatment_plan", ageMonths: 0 },
      ],
      history: [
        { code: "27211", site: "46", monthsAgo: 108 },
        { code: "27201", site: "16", monthsAgo: 40 },
      ],
      existingRestorations: [{ site: "46", ageMonths: 108 }],
    },
    rawNotes:
      "Patient: Jordan Avery, DOB: 1974-03-18, CDCP ID 12345678901. Call (416) 555-0199 or jordan.avery@example.com. Postal code M5V 2T6. " +
      "Mr. Avery reports pain on biting at 46. Existing PFM crown (approx. 9 yrs) shows open distal margin with recurrent caries; " +
      "mesio-lingual cusp fractured. Remaining coronal structure insufficient to retain a crown without a core. Tooth vital, no periapical findings.",
    patient: { name: "Jordan Avery", dob: "1974-03-18", memberId: "12345678901", phone: "(416) 555-0199", postal: "M5V 2T6" },
  },
  {
    id: "demo-extra-scaling",
    title: "Extra scaling units — generalized periodontitis",
    summary:
      "Adult with generalized 5–6 mm pockets. 4 units already used this year; 4 more requested, which crosses the CDCP 4-unit threshold.",
    input: {
      packId: "cdcp-2026",
      patientAge: 44,
      copayTierId: "tier-0",
      procedures: [{ code: "43424", quantity: 1 }],
      evidence: [{ kind: "perio_chart_6pt", ageMonths: 2 }, { kind: "radiograph", ageMonths: 3 }],
      history: [{ code: "43424", monthsAgo: 5 }],
    },
    rawNotes:
      "Pt: Priya Raman, born on 12/07/1982, member 987 6543 2109, phone 647-555-0142. " +
      "6-point charting shows generalized 5–6 mm probing depths with bleeding on probing in all sextants and heavy subgingival calculus. " +
      "Four units of scaling completed 5 months ago; residual calculus and persistent inflammation. Requesting 4 additional units.",
    patient: { name: "Priya Raman", dob: "1982-12-07", memberId: "98765432109", phone: "647-555-0142", postal: "M4C 1B2" },
  },
  {
    id: "demo-n05-appeal",
    title: "N05 denial — implant crown appeal",
    summary:
      "Implant-supported crown on 36 denied under exclusion N05. Draft a reconsideration letter and track the 60-day window.",
    input: {
      packId: "cdcp-2026",
      patientAge: 67,
      copayTierId: "tier-60",
      procedures: [{ code: "79601", site: "36" }],
      evidence: [{ kind: "radiograph", ageMonths: 1, site: "36" }],
      history: [],
    },
    rawNotes:
      "Client: Marguerite Tremblay, Date of Birth: March 9, 1959, ID 55512345678, email m.tremblay@example.org, H2X 1Y4. " +
      "Implant at 36 placed privately in 2023 and osseointegrated. Patient cannot tolerate a removable partial due to severe gag reflex documented over two attempts. " +
      "Requesting review of the denial given the absence of a tolerable covered alternative.",
    patient: { name: "Marguerite Tremblay", dob: "1959-03-09", memberId: "55512345678", phone: "514-555-0100", postal: "H2X 1Y4" },
    appeal: {
      denialReason: "Implant-supported crowns are not an eligible benefit under the plan.",
      denialCode: "N05",
      decisionDate: "2026-11-20",
    },
  },
];

export function getSeedCase(id: string): SeedCase | undefined {
  return SEED_CASES.find((c) => c.id === id);
}
