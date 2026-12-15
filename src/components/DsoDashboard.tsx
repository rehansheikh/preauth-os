"use client";

import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Building2,
  Clock,
  Download,
  FileDown,
  Info,
  Percent,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import {
  DSO_CLINICS,
  dsoDenialDrivers,
  dsoKpis,
  filterClinics,
  sortClinics,
  type DsoPms,
  type DsoProvince,
  type PmsFilter,
  type ProvinceFilter,
  type SortDir,
  type SortKey,
} from "@/lib/dso/network";
import { formatCad } from "@/lib/copay-calculator";
import { clinicsToCsv, downloadCsvFile } from "@/lib/analytics/export";
import { recommendedActions } from "@/lib/analytics/metrics";
import { downloadPdf, generateExecutiveReportPdf } from "@/lib/pdf-generator";

const PROVINCES: (ProvinceFilter)[] = ["ALL", "ON", "BC", "AB", "QC"];
const PMS_LIST: PmsFilter[] = ["ALL", "Dentrix", "ABELdent", "Cleardent"];

const COLUMNS: { key: SortKey; label: string; numeric?: boolean }[] = [
  { key: "name", label: "Clinic" },
  { key: "province", label: "Province" },
  { key: "pms", label: "PMS" },
  { key: "monthlyPreAuths", label: "Monthly pre-auths", numeric: true },
  { key: "readinessScore", label: "Readiness", numeric: true },
  { key: "firstPassAfter", label: "First-pass %", numeric: true },
  { key: "topDenialCode", label: "Top denial" },
  { key: "revenueAtRiskCad", label: "Revenue at risk", numeric: true },
];

export function DsoDashboard() {
  const [province, setProvince] = useState<ProvinceFilter>("ALL");
  const [pms, setPms] = useState<PmsFilter>("ALL");
  const [sortKey, setSortKey] = useState<SortKey>("revenueAtRiskCad");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  const clinics = useMemo(() => filterClinics(DSO_CLINICS, { province, pms }), [province, pms]);
  const sorted = useMemo(() => sortClinics(clinics, sortKey, sortDir), [clinics, sortKey, sortDir]);
  const kpis = useMemo(() => dsoKpis(clinics), [clinics]);
  // Dynamic Pareto: derived from the clinics matching the active filters.
  const drivers = useMemo(() => dsoDenialDrivers(clinics), [clinics]);

  const exportCsv = () => {
    downloadCsvFile(`preauthos-dso-network-${province}-${pms}.csv`, clinicsToCsv(sorted));
  };

  const downloadExecutiveReport = () => {
    const doc = generateExecutiveReportPdf({
      mode: "network",
      generatedAt: new Date().toISOString().slice(0, 10),
      provenance: `DSO NETWORK (ILLUSTRATIVE DEMO) - fictional 15-clinic dataset, filtered: Province=${province}, PMS=${pms} (${clinics.length} clinics)`,
      // jsPDF's built-in Helvetica has no glyph for the Unicode arrow (→), so
      // the PDF receives the ASCII form ("->"); the on-screen cards keep →.
      kpis: kpiCards.map((k) => ({ label: k.label, value: k.value.replace(/\u2192/g, "->") })),
      denialDrivers: drivers.map((drv) => ({
        label: drv.label,
        display: `${drv.count} clinic${drv.count === 1 ? "" : "s"} (${drv.percent}%)`,
      })),
      actions: recommendedActions(drivers),
    });
    downloadPdf(doc, "preauthos-dso-executive-report.pdf");
  };

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir(key === "name" || key === "province" || key === "pms" || key === "topDenialCode" ? "asc" : "desc");
    }
  };

  const kpiCards = [
    {
      label: "Network First-Pass Approval Rate",
      value: `${kpis.firstPassBefore}% → ${kpis.firstPassAfter}%`,
      sub: "Before vs. after PreAuthOS lint",
      icon: Percent,
      tone: "text-teal-700",
    },
    {
      label: "Monthly Crown & Denture Production Protected",
      value: formatCad(kpis.productionProtectedCad),
      sub: `${kpis.clinicCount} clinic${kpis.clinicCount === 1 ? "" : "s"} in view`,
      icon: TrendingUp,
      tone: "text-emerald-700",
    },
    {
      label: "Active 60-Day Appeal Deadlines",
      value: String(kpis.appealDeadlines),
      sub: "Across the filtered network",
      icon: ShieldCheck,
      tone: "text-amber-700",
    },
    {
      label: "Staff Hours Saved / Week",
      value: `${kpis.staffHoursSavedPerWeek}h`,
      sub: "Reception & treatment coordinators",
      icon: Clock,
      tone: "text-sky-700",
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
        <p className="flex items-start gap-2">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            <strong>Illustrative Multi-Clinic Demo Dataset</strong> — Fictional 15-clinic Canadian DSO; not real
            patient or clinic data. All figures are invented for demonstration.
          </span>
        </p>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Building2 className="h-4 w-4 text-teal-700" aria-hidden />
            DSO Multi-Clinic HQ
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={downloadExecutiveReport}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <FileDown className="h-3.5 w-3.5" aria-hidden />
              Download Executive Report PDF
            </button>
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-teal-500 hover:bg-teal-50"
            >
              <Download className="h-3.5 w-3.5" aria-hidden />
              Export CSV
            </button>
            <div role="radiogroup" aria-label="Filter by province" className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {PROVINCES.map((p) => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={province === p}
                  onClick={() => setProvince(p as DsoProvince | "ALL")}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                    province === p ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
            <div role="radiogroup" aria-label="Filter by PMS" className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {PMS_LIST.map((p) => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={pms === p}
                  onClick={() => setPms(p as DsoPms | "ALL")}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                    pms === p ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {kpiCards.map(({ label, value, sub, icon: Icon, tone }) => (
            <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <Icon className={`h-3.5 w-3.5 ${tone}`} aria-hidden />
                {label}
              </p>
              <p className={`mt-1 text-lg font-bold ${tone}`}>{value}</p>
              <p className="mt-0.5 text-[11px] text-slate-400">{sub}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <section aria-label="Clinic benchmark table" className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                {COLUMNS.map((c) => (
                  <th key={c.key} className={`px-3 py-2.5 font-medium ${c.numeric ? "text-right" : ""}`}>
                    <button
                      type="button"
                      onClick={() => toggleSort(c.key)}
                      className="inline-flex items-center gap-1 hover:text-slate-800"
                      aria-label={`Sort by ${c.label}`}
                    >
                      {c.label}
                      {sortKey === c.key &&
                        (sortDir === "asc" ? <ArrowUp className="h-3 w-3" aria-hidden /> : <ArrowDown className="h-3 w-3" aria-hidden />)}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((c) => (
                <tr key={c.id} className="border-b border-slate-100">
                  <td className="px-3 py-2.5 font-semibold text-slate-800">{c.name}</td>
                  <td className="px-3 py-2.5">{c.province}</td>
                  <td className="px-3 py-2.5">{c.pms}</td>
                  <td className="px-3 py-2.5 text-right">{c.monthlyPreAuths}</td>
                  <td className="px-3 py-2.5 text-right">
                    <span
                      className={`rounded px-1.5 py-0.5 font-semibold ${
                        c.readinessScore >= 90
                          ? "bg-emerald-50 text-emerald-700"
                          : c.readinessScore >= 85
                            ? "bg-amber-50 text-amber-700"
                            : "bg-rose-50 text-rose-700"
                      }`}
                    >
                      {c.readinessScore}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    {c.firstPassBefore}% → <span className="font-semibold text-emerald-700">{c.firstPassAfter}%</span>
                  </td>
                  <td className="px-3 py-2.5">
                    <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px]">{c.topDenialCode}</code>
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold text-rose-700">{formatCad(c.revenueAtRiskCad)}</td>
                </tr>
              ))}
              {sorted.length === 0 && (
                <tr>
                  <td colSpan={COLUMNS.length} className="px-3 py-6 text-center text-slate-500">
                    No clinics match these filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>

        <section aria-label="Top denial drivers" className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-900">Top Denial Drivers — Filtered Network</h2>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Derived live from the {clinics.length} clinic{clinics.length === 1 ? "" : "s"} matching the active
            Province / PMS filters (each clinic&apos;s top driver).
          </p>
          <ul className="mt-3 flex flex-col gap-3">
            {drivers.map((d) => (
              <li key={d.code}>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-slate-700">{d.label}</span>
                  <span className="font-semibold text-slate-500">
                    {d.count} clinic{d.count === 1 ? "" : "s"} · {d.percent}%
                  </span>
                </div>
                <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-teal-600"
                    style={{ width: `${(d.percent / Math.max(...drivers.map((x) => x.percent))) * 100}%` }}
                  />
                </div>
              </li>
            ))}
            {drivers.length === 0 && (
              <li className="text-xs text-slate-500">No clinics match these filters.</li>
            )}
          </ul>
          <p className="mt-3 text-[11px] text-slate-400">Illustrative filtered distribution (fictional data).</p>
        </section>
      </div>
    </div>
  );
}
