"use client";

import { useMemo, useRef, useState } from "react";
import { Calculator, Download, FileWarning, Languages, Upload } from "lucide-react";
import {
  CDCP_COPAY_TIERS,
  estimateCopay,
  formatCad,
  ILLUSTRATIVE_FEE_GUIDES,
  parseFeeCsv,
  type CopayPercent,
  type FeeRow,
  type Province,
} from "@/lib/copay-calculator";
import { downloadPdf, generateConsentSheetPdf } from "@/lib/pdf-generator";
import { useI18n } from "@/lib/i18n/LocaleProvider";
import type { MessageKey } from "@/lib/i18n/messages";

const PROVINCE_KEYS: Record<Province | "ALL", MessageKey> = {
  ON: "copay.provON",
  BC: "copay.provBC",
  AB: "copay.provAB",
  CUSTOM: "copay.provCustom",
  ALL: "copay.provAll",
};

const inputClass =
  "h-8 w-24 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-800 focus:border-teal-600 focus:outline-none";

export function CopayEstimator() {
  const { t, locale } = useI18n();
  const [rows, setRows] = useState<FeeRow[]>([...ILLUSTRATIVE_FEE_GUIDES]);
  const [province, setProvince] = useState<Province | "ALL">("ON");
  const [copayPercent, setCopayPercent] = useState<CopayPercent>(40);
  const [selected, setSelected] = useState<Set<string>>(new Set(["ON:27211", "ON:25711"]));
  const [csvErrors, setCsvErrors] = useState<{ line: number; message: string }[] | null>(null);
  const [clinicName, setClinicName] = useState("");
  const csvInputRef = useRef<HTMLInputElement>(null);

  const visibleRows = useMemo(
    () => (province === "ALL" ? rows : rows.filter((r) => r.province === province)),
    [rows, province],
  );

  const selectedRows = useMemo(
    () => visibleRows.filter((r) => selected.has(`${r.province}:${r.code}`)),
    [visibleRows, selected],
  );
  const estimate = useMemo(() => estimateCopay(selectedRows, copayPercent), [selectedRows, copayPercent]);

  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const updateRow = (province_: Province, code: string, field: "payerFee" | "clinicFee", value: string) => {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return;
    setRows((prev) => prev.map((r) => (r.province === province_ && r.code === code ? { ...r, [field]: n } : r)));
  };

  const importCsv = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const result = parseFeeCsv(text);
    if (result.rows.length > 0) {
      // Imported rows replace the illustrative guide for the clinic's own fees.
      setRows((prev) => [...prev.filter((r) => r.province !== "CUSTOM"), ...result.rows]);
      setProvince("CUSTOM");
      setSelected(new Set());
    }
    setCsvErrors(result.errors.length > 0 ? result.errors : null);
    if (csvInputRef.current) csvInputRef.current.value = "";
  };

  const downloadConsent = (lang: "en" | "fr") => {
    if (selectedRows.length === 0) return;
    const doc = generateConsentSheetPdf({ lang, clinicName, rows: selectedRows, copayPercent });
    downloadPdf(doc, `preauthos-consent-${lang}.pdf`);
  };

  const totals = estimate.totals;
  const waterfall = [
    { label: "Payer pays", value: totals.payerPays, class: "bg-teal-600" },
    { label: "Patient co-pay", value: totals.patientCopay, class: "bg-amber-400" },
    { label: "Balance billing", value: totals.balanceBillingDifference, class: "bg-rose-400" },
  ];
  const clinicTotal = Math.max(totals.clinicFee, 1);

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Calculator className="h-4 w-4 text-teal-700" aria-hidden />
            {t("copay.title")}
          </h1>
          <p className="text-[11px] text-slate-500">{t("footer.regulatory")}</p>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
            {t("copay.feeGuide")}
            <select
              value={province}
              onChange={(e) => setProvince(e.target.value as Province | "ALL")}
              className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs"
            >
              {(Object.keys(PROVINCE_KEYS) as (Province | "ALL")[]).map((id) => (
                <option key={id} value={id}>{t(PROVINCE_KEYS[id])}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
            {t("studio.fieldTier")}
            <select
              value={copayPercent}
              onChange={(e) => setCopayPercent(Number(e.target.value) as CopayPercent)}
              className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs"
            >
              {CDCP_COPAY_TIERS.map((p) => (
                <option key={p} value={p}>{p}%</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
            {t("copay.clinicName")}
            <input
              value={clinicName}
              onChange={(e) => setClinicName(e.target.value)}
              placeholder={t("copay.clinicPlaceholder")}
              className="h-8 w-44 rounded-md border border-slate-300 bg-white px-2 text-xs"
            />
          </label>
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => void importCsv(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-teal-500 hover:bg-teal-50"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden />
            {t("copay.importCsv")}
          </button>
        </div>

        {csvErrors && (
          <div role="alert" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            <p className="flex items-center gap-1.5 font-semibold">
              <FileWarning className="h-3.5 w-3.5" aria-hidden />
              {t("copay.csvSkipped")}
            </p>
            <ul className="mt-1 list-disc pl-5">
              {csvErrors.slice(0, 5).map((e) => (
                <li key={e.line}>{t("copay.line")} {e.line} : {e.message}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-2 font-medium">{t("copay.select")}</th>
                <th className="py-2 pr-2 font-medium">{t("copay.procedure")}</th>
                <th className="py-2 pr-2 font-medium">{t("copay.payerFee")}</th>
                <th className="py-2 pr-2 font-medium">{t("copay.clinicFee")}</th>
                <th className="py-2 pr-2 font-medium">{t("copay.payerPays")}</th>
                <th className="py-2 pr-2 font-medium">{t("copay.patientOwes")}</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((r) => {
                const key = `${r.province}:${r.code}`;
                const isSelected = selected.has(key);
                const line = estimate.lines.find((l) => l.province === r.province && l.code === r.code && isSelected);
                return (
                  <tr key={key} className={`border-b border-slate-100 ${isSelected ? "bg-teal-50/40" : ""}`}>
                    <td className="py-2 pr-2">
                      <input
                        type="checkbox"
                        aria-label={`Select ${r.code} ${r.description}`}
                        checked={isSelected}
                        onChange={() => toggle(key)}
                        className="h-4 w-4 accent-teal-700"
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <span className="font-mono font-semibold text-slate-700">{r.code}</span>{" "}
                      {r.description}
                      <span className="ml-1 rounded bg-slate-100 px-1 py-0.5 text-[10px] text-slate-500">{r.province}</span>
                    </td>
                    <td className="py-2 pr-2">
                      <input
                        aria-label={`Payer grid fee for ${r.code}`}
                        className={inputClass}
                        type="number"
                        min={0}
                        value={r.payerFee}
                        onChange={(e) => updateRow(r.province, r.code, "payerFee", e.target.value)}
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <input
                        aria-label={`Clinic fee for ${r.code}`}
                        className={inputClass}
                        type="number"
                        min={0}
                        value={r.clinicFee}
                        onChange={(e) => updateRow(r.province, r.code, "clinicFee", e.target.value)}
                      />
                    </td>
                    <td className="py-2 pr-2 text-slate-700">{line ? formatCad(line.payerPays) : "-"}</td>
                    <td className="py-2 pr-2 font-semibold text-rose-700">{line ? formatCad(line.patientOutOfPocket) : "-"}</td>
                  </tr>
                );
              })}
              {visibleRows.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-4 text-center text-slate-500">{t("copay.noRows")}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-label="Cost waterfall" className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-900">{t("copay.waterfall")}</h2>
        {selectedRows.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">{t("copay.selectHint")}</p>
        ) : (
          <>
            <div className="mt-3 flex h-8 w-full overflow-hidden rounded-lg" role="img" aria-label="Cost breakdown bar">
              {waterfall
                .filter((s) => s.value > 0)
                .map((s) => (
                  <div
                    key={s.label}
                    className={`${s.class} flex items-center justify-center text-[10px] font-semibold text-white`}
                    style={{ width: `${(s.value / clinicTotal) * 100}%` }}
                    title={`${s.label}: ${formatCad(s.value)}`}
                  >
                    {s.value / clinicTotal > 0.12 ? formatCad(s.value) : ""}
                  </div>
                ))}
            </div>
            <ul className="mt-3 grid gap-1 text-xs text-slate-600 sm:grid-cols-3">
              {waterfall.map((s) => (
                <li key={s.label} className="flex items-center gap-1.5">
                  <span className={`inline-block h-3 w-3 rounded-sm ${s.class}`} aria-hidden />
                  {s.label === "Payer pays" ? t("copay.legendPayer") : s.label === "Patient co-pay" ? t("copay.legendCopay") : t("copay.legendBalance")}: <span className="font-semibold">{formatCad(s.value)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-800">
              {t("copay.totalOop")} {formatCad(totals.patientOutOfPocket)}
              <span className="ml-2 text-xs font-normal text-rose-600">
                ({t("copay.copayWord")} {formatCad(totals.patientCopay)} + {t("copay.balanceWord")} {formatCad(totals.balanceBillingDifference)}, {t("copay.clinicTotal")} {formatCad(totals.clinicFee)})
              </span>
            </p>
          </>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={selectedRows.length === 0}
            onClick={() => downloadConsent("en")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50 ${
              locale === "en"
                ? "bg-teal-700 text-white hover:bg-teal-800"
                : "border border-slate-300 bg-white text-slate-700 hover:border-teal-500 hover:bg-teal-50"
            }`}
          >
            <Download className="h-3.5 w-3.5" aria-hidden />
            {t("copay.downloadEn")}
          </button>
          <button
            type="button"
            disabled={selectedRows.length === 0}
            onClick={() => downloadConsent("fr")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50 ${
              locale === "fr"
                ? "bg-teal-700 text-white hover:bg-teal-800"
                : "border border-slate-300 bg-white text-slate-700 hover:border-teal-500 hover:bg-teal-50"
            }`}
          >
            <Languages className="h-3.5 w-3.5" aria-hidden />
            {t("copay.downloadFr")}
          </button>
          <span className="text-[11px] text-slate-500">{t("copay.browserNote")}</span>
        </div>
      </section>
    </div>
  );
}
