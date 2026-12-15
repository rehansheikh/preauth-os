/**
 * Co-pay and balance-billing estimator. Pure math + data so it is fully
 * unit-testable. All pre-loaded fees are ILLUSTRATIVE placeholders, not any
 * provincial association's copyrighted fee guide.
 */

export type Province = "ON" | "BC" | "AB" | "CUSTOM";

export interface FeeRow {
  code: string;
  description: string;
  province: Province;
  /** Payer guide allowance in CAD. */
  payerFee: number;
  /** What the clinic charges in CAD. */
  clinicFee: number;
}

/**
 * Illustrative fee rows for ON / BC / AB. Invented numbers chosen only to be
 * plausible; every surface that shows them labels them as illustrative.
 */
export const ILLUSTRATIVE_FEE_GUIDES: readonly FeeRow[] = [
  { code: "27201", description: "Crown - porcelain/ceramic", province: "ON", payerFee: 1150, clinicFee: 1420 },
  { code: "27201", description: "Crown - porcelain/ceramic", province: "BC", payerFee: 1095, clinicFee: 1360 },
  { code: "27201", description: "Crown - porcelain/ceramic", province: "AB", payerFee: 1210, clinicFee: 1490 },
  { code: "27211", description: "Crown - porcelain fused to metal", province: "ON", payerFee: 1080, clinicFee: 1330 },
  { code: "27211", description: "Crown - porcelain fused to metal", province: "BC", payerFee: 1030, clinicFee: 1275 },
  { code: "27211", description: "Crown - porcelain fused to metal", province: "AB", payerFee: 1140, clinicFee: 1400 },
  { code: "25711", description: "Core / build-up, bonded", province: "ON", payerFee: 320, clinicFee: 395 },
  { code: "25711", description: "Core / build-up, bonded", province: "BC", payerFee: 305, clinicFee: 380 },
  { code: "25711", description: "Core / build-up, bonded", province: "AB", payerFee: 335, clinicFee: 415 },
  { code: "43421", description: "Scaling - 1 unit", province: "ON", payerFee: 78, clinicFee: 96 },
  { code: "43421", description: "Scaling - 1 unit", province: "BC", payerFee: 74, clinicFee: 92 },
  { code: "43421", description: "Scaling - 1 unit", province: "AB", payerFee: 82, clinicFee: 100 },
  { code: "33111", description: "Root canal therapy - one canal", province: "ON", payerFee: 610, clinicFee: 780 },
  { code: "33111", description: "Root canal therapy - one canal", province: "BC", payerFee: 580, clinicFee: 745 },
  { code: "33111", description: "Root canal therapy - one canal", province: "AB", payerFee: 640, clinicFee: 820 },
  { code: "53101", description: "Partial denture - cast metal framework", province: "ON", payerFee: 1380, clinicFee: 1750 },
  { code: "53101", description: "Partial denture - cast metal framework", province: "BC", payerFee: 1320, clinicFee: 1680 },
  { code: "53101", description: "Partial denture - cast metal framework", province: "AB", payerFee: 1450, clinicFee: 1840 },
];

export type CopayPercent = 0 | 40 | 60;

export const CDCP_COPAY_TIERS: readonly CopayPercent[] = [0, 40, 60];

export interface EstimateLine {
  code: string;
  province: Province;
  description: string;
  payerGridFee: number;
  clinicFee: number;
  payerPays: number;
  patientCopay: number;
  /** Clinic fee above the payer grid (what balance billing adds). */
  balanceBillingDifference: number;
  patientOutOfPocket: number;
}

export interface Estimate {
  lines: EstimateLine[];
  totals: {
    payerGridFee: number;
    clinicFee: number;
    payerPays: number;
    patientCopay: number;
    balanceBillingDifference: number;
    patientOutOfPocket: number;
  };
  copayPercent: CopayPercent;
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Per line: the payer covers (1 - co-pay) of its grid fee; the patient owes
 * the co-pay share of the grid fee plus anything the clinic charges above it.
 */
export function estimateCopay(rows: readonly FeeRow[], copayPercent: CopayPercent): Estimate {
  const share = copayPercent / 100;
  const lines: EstimateLine[] = rows.map((r) => {
    const payerPays = round2(r.payerFee * (1 - share));
    const patientCopay = round2(r.payerFee * share);
    const balanceBillingDifference = round2(Math.max(0, r.clinicFee - r.payerFee));
    return {
      code: r.code,
      province: r.province,
      description: r.description,
      payerGridFee: round2(r.payerFee),
      clinicFee: round2(r.clinicFee),
      payerPays,
      patientCopay,
      balanceBillingDifference,
      patientOutOfPocket: round2(patientCopay + balanceBillingDifference),
    };
  });
  const sum = (pick: (l: EstimateLine) => number) => round2(lines.reduce((s, l) => s + pick(l), 0));
  return {
    lines,
    totals: {
      payerGridFee: sum((l) => l.payerGridFee),
      clinicFee: sum((l) => l.clinicFee),
      payerPays: sum((l) => l.payerPays),
      patientCopay: sum((l) => l.patientCopay),
      balanceBillingDifference: sum((l) => l.balanceBillingDifference),
      patientOutOfPocket: sum((l) => l.patientOutOfPocket),
    },
    copayPercent,
  };
}

// ---------------------------------------------------------------------------
// Clinic fee CSV import
// ---------------------------------------------------------------------------

export interface CsvImportResult {
  rows: FeeRow[];
  errors: { line: number; message: string }[];
}

/**
 * Parses a clinic fee CSV. Expected header (optional):
 *   code,description,payer_fee,clinic_fee
 * Values must be non-negative numbers; bad lines are skipped and reported.
 */
export function parseFeeCsv(text: string, province: Province = "CUSTOM"): CsvImportResult {
  const rows: FeeRow[] = [];
  const errors: CsvImportResult["errors"] = [];
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "");

  lines.forEach((line, index) => {
    const parts = line.split(",").map((p) => p.trim());
    if (index === 0 && /code\s*,\s*description/i.test(line)) return; // header
    if (parts.length < 4) {
      errors.push({ line: index + 1, message: `Expected 4 columns, found ${parts.length}` });
      return;
    }
    const [code, description, payerRaw, clinicRaw] = parts;
    const payerFee = Number(payerRaw);
    const clinicFee = Number(clinicRaw);
    if (!/^[A-Za-z0-9-]{1,16}$/.test(code)) {
      errors.push({ line: index + 1, message: `Invalid procedure code "${code.slice(0, 20)}"` });
      return;
    }
    if (!description) {
      errors.push({ line: index + 1, message: "Missing description" });
      return;
    }
    if (!Number.isFinite(payerFee) || payerFee < 0 || !Number.isFinite(clinicFee) || clinicFee < 0) {
      errors.push({ line: index + 1, message: "Fees must be non-negative numbers" });
      return;
    }
    rows.push({ code, description, province, payerFee: round2(payerFee), clinicFee: round2(clinicFee) });
  });

  return { rows, errors };
}

/** Formats a CAD amount, e.g. 1234.5 -> "$1,234.50". */
export function formatCad(n: number): string {
  return `$${n.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
