import { describe, expect, it } from "vitest";
import {
  CDCP_COPAY_TIERS,
  estimateCopay,
  formatCad,
  ILLUSTRATIVE_FEE_GUIDES,
  parseFeeCsv,
  type FeeRow,
} from "@/lib/copay-calculator";
import { daysRemaining } from "@/lib/ui/appeal-utils";

describe("copay calculator — math", () => {
  const row = (payerFee: number, clinicFee: number): FeeRow => ({
    code: "27201",
    description: "Crown",
    province: "ON",
    payerFee,
    clinicFee,
  });

  it("splits the payer grid fee into payer share and patient co-pay at 0/40/60%", () => {
    for (const tier of CDCP_COPAY_TIERS) {
      const e = estimateCopay([row(1000, 1000)], tier);
      expect(e.totals.payerPays).toBe(1000 - tier * 10);
      expect(e.totals.patientCopay).toBe(tier * 10);
      expect(e.totals.payerPays + e.totals.patientCopay).toBe(1000);
    }
  });

  it("adds balance billing only when the clinic fee exceeds the payer grid", () => {
    const e = estimateCopay([row(1000, 1250)], 40);
    expect(e.totals.balanceBillingDifference).toBe(250);
    expect(e.totals.patientOutOfPocket).toBe(650); // 400 co-pay + 250 balance
    // Clinic at or below the grid bills no balance.
    const none = estimateCopay([row(1000, 1000)], 40);
    expect(none.totals.balanceBillingDifference).toBe(0);
    expect(none.totals.patientOutOfPocket).toBe(400);
  });

  it("computes totals across multiple lines with cent rounding", () => {
    const e = estimateCopay([row(78.33, 95.5), row(1150, 1420)], 60);
    expect(e.lines).toHaveLength(2);
    expect(e.totals.payerGridFee).toBe(1228.33);
    expect(e.totals.clinicFee).toBe(1515.5);
    expect(e.totals.patientCopay).toBeCloseTo(1228.33 * 0.6, 2);
    expect(e.totals.payerPays).toBeCloseTo(1228.33 * 0.4, 2);
    expect(e.totals.patientOutOfPocket).toBeCloseTo(1228.33 * 0.6 + (1515.5 - 1228.33), 2);
  });

  it("returns zero totals for an empty selection", () => {
    const e = estimateCopay([], 40);
    expect(e.totals).toMatchObject({
      payerGridFee: 0,
      clinicFee: 0,
      payerPays: 0,
      patientCopay: 0,
      balanceBillingDifference: 0,
      patientOutOfPocket: 0,
    });
  });

  it("formats CAD amounts", () => {
    expect(formatCad(1234.5)).toBe("$1,234.50");
    expect(formatCad(0)).toBe("$0.00");
  });

  it("preserves distinct province values when the same code exists in ON and BC", () => {
    const e = estimateCopay(
      [
        { code: "27201", description: "Crown", province: "ON", payerFee: 1000, clinicFee: 1200 },
        { code: "27201", description: "Crown", province: "BC", payerFee: 900, clinicFee: 1100 },
      ],
      40,
    );
    // Each province keeps its own line — no code-only matching.
    expect(e.lines.map((l) => `${l.province}:${l.code}`)).toEqual(["ON:27201", "BC:27201"]);
    expect(e.lines[0]).toMatchObject({ province: "ON", payerGridFee: 1000, patientOutOfPocket: 600 });
    expect(e.lines[1]).toMatchObject({ province: "BC", payerGridFee: 900, patientOutOfPocket: 560 });
    // Totals sum across both provinces.
    expect(e.totals.payerGridFee).toBe(1900);
    expect(e.totals.patientOutOfPocket).toBe(1160);
  });
});

describe("copay calculator — illustrative guides", () => {
  it("ships ON/BC/AB rows for every procedure, all clearly non-association placeholders", () => {
    const provinces = new Set(ILLUSTRATIVE_FEE_GUIDES.map((r) => r.province));
    expect(provinces).toEqual(new Set(["ON", "BC", "AB"]));
    for (const r of ILLUSTRATIVE_FEE_GUIDES) {
      expect(r.payerFee).toBeGreaterThan(0);
      expect(r.clinicFee).toBeGreaterThanOrEqual(r.payerFee);
    }
    // Same code+description in all three provinces.
    const codes = new Set(ILLUSTRATIVE_FEE_GUIDES.map((r) => r.code));
    expect(codes.size).toBe(6);
    for (const code of codes) {
      expect(ILLUSTRATIVE_FEE_GUIDES.filter((r) => r.code === code)).toHaveLength(3);
    }
  });
});

describe("copay calculator — clinic CSV import", () => {
  it("parses rows with and without a header, marking them CUSTOM", () => {
    const withHeader = parseFeeCsv("code,description,payer_fee,clinic_fee\n27201,Crown,1000,1200\n43421,Scaling,78,95");
    expect(withHeader.rows).toEqual([
      { code: "27201", description: "Crown", province: "CUSTOM", payerFee: 1000, clinicFee: 1200 },
      { code: "43421", description: "Scaling", province: "CUSTOM", payerFee: 78, clinicFee: 95 },
    ]);
    expect(withHeader.errors).toEqual([]);
    const noHeader = parseFeeCsv("27201,Crown,1000,1200");
    expect(noHeader.rows).toHaveLength(1);
  });

  it("rejects bad codes, missing columns and negative/non-numeric fees with line-level errors", () => {
    const result = parseFeeCsv(
      ["bad code!,Desc,10,20", "27201,Desc,not-a-number,20", "27201,Desc,10,-5", "27201,Desc,10", "27201,Desc,10,20"].join("\n"),
    );
    expect(result.rows).toHaveLength(1); // only the last line is valid
    expect(result.errors.map((e) => e.line)).toEqual([1, 2, 3, 4]);
  });

  it("ignores blank lines and trailing whitespace", () => {
    const result = parseFeeCsv("\n  27201 , Crown , 1000 , 1200 \n\n");
    expect(result.rows).toEqual([
      { code: "27201", description: "Crown", province: "CUSTOM", payerFee: 1000, clinicFee: 1200 },
    ]);
    expect(result.errors).toEqual([]);
  });
});

describe("appeal deadline countdown helper", () => {
  it("counts whole days and goes negative once past", () => {
    expect(daysRemaining("2027-01-19", "2026-12-15")).toBe(35);
    expect(daysRemaining("2027-01-19", "2027-01-19")).toBe(0);
    expect(daysRemaining("2027-01-19", "2027-01-20")).toBe(-1);
    expect(daysRemaining("2026-12-31", "2026-12-01")).toBe(30);
  });

  it("throws on invalid dates", () => {
    expect(() => daysRemaining("not-a-date", "2026-12-15")).toThrow(RangeError);
  });
});
