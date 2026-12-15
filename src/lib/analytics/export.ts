import type { StoredCase } from "@/lib/storage/adapter";
import type { Clinic } from "@/lib/dso/network";

/**
 * De-identified RFC-4180 CSV exports for both audiences.
 *
 * Zero-PHI by construction: the notes column is deliberately excluded — the
 * export never contains free-text clinical notes. Every cell is additionally
 * hardened against spreadsheet formula injection (Excel/Sheets execute cells
 * starting with = + - @, tab or CR), so a hostile title can't become a formula
 * when the CSV is opened in Excel.
 */

/** Cells starting with these prefixes are neutralized with a leading apostrophe. */
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/** RFC-4180 field escaping + formula-injection neutralization. */
export function csvCell(value: unknown): string {
  let s = value === undefined || value === null ? "" : String(value);
  if (FORMULA_PREFIX.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toCsv(columns: readonly string[], rows: readonly Record<string, unknown>[]): string {
  const header = columns.map(csvCell).join(",");
  const body = rows.map((r) => columns.map((c) => csvCell(r[c])).join(","));
  return [header, ...body].join("\r\n");
}

const CASE_COLUMNS = [
  "id",
  "title",
  "status",
  "estimatedValueCad",
  "submittedAt",
  "decisionDate",
  "denialCode",
  "payerRef",
  "packId",
  "createdAt",
  "updatedAt",
] as const;

/** Live pipeline cases — de-identified operational fields only, never notes. */
export function casesToCsv(records: readonly StoredCase[]): string {
  return toCsv(
    CASE_COLUMNS,
    records.map((r) => ({
      id: r.id,
      title: r.title,
      status: r.status,
      estimatedValueCad: r.estimatedValueCad,
      submittedAt: r.submittedAt,
      decisionDate: r.decisionDate,
      denialCode: r.denialCode,
      payerRef: r.payerRef,
      packId: r.packId,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    })),
  );
}

const CLINIC_COLUMNS = [
  "id",
  "name",
  "province",
  "pms",
  "monthlyPreAuths",
  "readinessScore",
  "firstPassBefore",
  "firstPassAfter",
  "topDenialCode",
  "revenueAtRiskCad",
  "productionProtectedCad",
  "appealDeadlines",
  "staffHoursSavedPerWeek",
] as const;

/** Filtered DSO network clinics (illustrative fictional dataset). */
export function clinicsToCsv(clinics: readonly Clinic[]): string {
  return toCsv(
    CLINIC_COLUMNS,
    clinics.map((c) => ({ ...c })),
  );
}

/** Triggers the browser download. No-op outside a DOM. */
export function downloadCsvFile(filename: string, csv: string): void {
  if (typeof document === "undefined") return;
  const blob = new Blob([`﻿${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
