"use client";

import { useEffect, useMemo, useState } from "react";
import { BarChart3, Download, FileDown, FlaskConical } from "lucide-react";
import { LocalBrowserStorageAdapter, type StoredCase } from "@/lib/storage/adapter";
import {
  ensurePipelineSeeded,
  pipelineKpis,
  resetDemoPipeline,
} from "@/lib/tracker/pipeline";
import {
  compareWithNetwork,
  dollarsTrendByWeek,
  evidenceCompliance,
  isSeedCase,
  liveCases,
  liveDenialDrivers,
  medianCycleTimeDays,
  outcomeFunnel,
  recommendedActions,
} from "@/lib/analytics/metrics";
import { casesToCsv, downloadCsvFile } from "@/lib/analytics/export";
import { DSO_CLINICS } from "@/lib/dso/network";
import { formatCad } from "@/lib/copay-calculator";
import { downloadPdf, generateExecutiveReportPdf } from "@/lib/pdf-generator";
import { DsoDashboard } from "@/components/DsoDashboard";
import {
  DonutChart,
  HBarChart,
  InsufficientData,
  KpiCard,
  TrendChart,
} from "@/components/charts/SvgCharts";

export type AnalyticsMode = "live" | "network";

/**
 * 5th tab — "Analytics & DSO HQ".
 *
 * Rule 8 separation: `My Clinic (Live)` reads ONLY the browser-local
 * Pre-Auth Pipeline; `DSO Network (Demo)` reads ONLY the fictional 15-clinic
 * dataset. The toggle picks one source at a time — numbers from the two are
 * never blended in a single chart (comparisons are strictly side-by-side).
 */
export function AnalyticsDashboard({ initialMode }: { initialMode: AnalyticsMode }) {
  const [mode, setMode] = useState<AnalyticsMode>(initialMode);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <BarChart3 className="h-4 w-4 text-teal-700" aria-hidden />
          Analytics &amp; Reporting
        </h1>
        <div
          role="radiogroup"
          aria-label="Analytics data source"
          className="flex rounded-lg border border-slate-300 bg-white p-0.5"
        >
          <button
            type="button"
            role="radio"
            aria-checked={mode === "live"}
            onClick={() => setMode("live")}
            className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
              mode === "live" ? "bg-teal-700 text-white" : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            My Clinic (Live)
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={mode === "network"}
            onClick={() => setMode("network")}
            className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
              mode === "network" ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            DSO Network (Demo)
          </button>
        </div>
      </div>

      {mode === "live" ? <LiveClinicAnalytics /> : <DsoDashboard />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// My Clinic (Live)
// ---------------------------------------------------------------------------

function LiveClinicAnalytics() {
  const store = typeof window !== "undefined" ? window.localStorage : undefined;
  const adapter = useMemo(() => new LocalBrowserStorageAdapter(store), [store]);
  const [records, setRecords] = useState<StoredCase[]>([]);
  const [booted, setBooted] = useState(false);
  const [includeSeeds, setIncludeSeeds] = useState(false);
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  useEffect(() => {
    void (async () => {
      await ensurePipelineSeeded(adapter, store);
      setRecords(await adapter.list());
      setBooted(true);
    })();
  }, [adapter, store]);

  const userCount = useMemo(() => records.filter((r) => !isSeedCase(r)).length, [records]);
  const seedCount = useMemo(() => records.filter(isSeedCase).length, [records]);
  const cases = useMemo(() => liveCases(records, { includeSeeds }), [records, includeSeeds]);

  const kpis = useMemo(() => pipelineKpis(cases, todayIso), [cases, todayIso]);
  const funnel = useMemo(() => outcomeFunnel(cases), [cases]);
  const drivers = useMemo(() => liveDenialDrivers(cases), [cases]);
  const trend = useMemo(() => dollarsTrendByWeek(cases), [cases]);
  const cycle = useMemo(() => medianCycleTimeDays(cases), [cases]);
  const compliance = useMemo(() => evidenceCompliance(cases), [cases]);
  const comparison = useMemo(
    () =>
      compareWithNetwork(
        {
          firstPassApprovalRate: funnel.firstPassApprovalRate,
          avgReadiness: kpis.avgReadiness,
          urgentDeadlines: kpis.urgentDeadlines,
        },
        DSO_CLINICS,
      ),
    [funnel.firstPassApprovalRate, kpis.avgReadiness, kpis.urgentDeadlines],
  );
  const actions = useMemo(() => recommendedActions(drivers), [drivers]);

  /** 1-click empty-state preview: restores the 4 seeds (only offered when no user cases exist) and shows them. */
  const previewWithSeeds = async () => {
    await resetDemoPipeline(adapter, store);
    setRecords(await adapter.list());
    setIncludeSeeds(true);
  };

  const exportCsv = () => {
    downloadCsvFile(
      `preauthos-my-clinic-${includeSeeds ? "with-demo-seeds" : "live"}.csv`,
      casesToCsv(cases),
    );
  };

  const downloadExecutiveReport = () => {
    const doc = generateExecutiveReportPdf({
      mode: "live",
      generatedAt: todayIso,
      provenance: `MY CLINIC (LIVE) - local browser pipeline, ${cases.length} case${cases.length === 1 ? "" : "s"}${
        includeSeeds && seedCount > 0
          ? ` (includes ${seedCount} synthetic pipeline seed${seedCount === 1 ? "" : "s"})`
          : " - demo seeds excluded"
      }`,
      kpis: [
        { label: "Dollars at Risk", value: formatCad(kpis.dollarsAtRisk) },
        { label: "Approved / Recovered", value: formatCad(kpis.approvedRecovered) },
        { label: "Urgent Deadlines < 15 days", value: String(kpis.urgentDeadlines) },
        { label: "Avg Readiness Score", value: `${kpis.avgReadiness}/100` },
      ],
      funnel: [
        { label: "Draft", value: String(funnel.counts.draft) },
        { label: "Ready", value: String(funnel.counts.ready) },
        { label: "Submitted", value: String(funnel.counts.submitted) },
        { label: "Approved", value: String(funnel.counts.approved) },
        { label: "Denied", value: String(funnel.counts.denied) },
        {
          label: "First-pass rate",
          value: funnel.firstPassApprovalRate === null ? "N/A" : `${funnel.firstPassApprovalRate}%`,
        },
      ],
      comparison,
      denialDrivers: drivers.map((d) => ({
        label: d.label,
        display: `${d.count} case${d.count === 1 ? "" : "s"}`,
      })),
      actions,
    });
    downloadPdf(doc, "preauthos-my-clinic-executive-report.pdf");
  };

  if (!booted) {
    return <p className="p-6 text-sm text-slate-500">Loading local analytics…</p>;
  }

  const isEmpty = cases.length === 0;

  return (
    <div className="flex flex-col gap-4">
      {/* Provenance + seed honesty controls */}
      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-300 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800">
            <FlaskConical className="h-3 w-3" aria-hidden />
            Live · local browser pipeline data
          </span>
          <span className="text-[11px] text-slate-500">
            De-identified metrics only · {userCount} user-saved case{userCount === 1 ? "" : "s"} · zero raw PHI
          </span>
          {includeSeeds && seedCount > 0 && (
            <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
              Includes {seedCount} synthetic pipeline seed{seedCount === 1 ? "" : "s"}
            </span>
          )}
          <span className="ml-auto flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <input
                type="checkbox"
                checked={includeSeeds}
                onChange={(e) => setIncludeSeeds(e.target.checked)}
                className="h-4 w-4 accent-teal-700"
              />
              Include 4 demo pipeline seeds
            </label>
            <button
              type="button"
              onClick={downloadExecutiveReport}
              disabled={isEmpty}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <FileDown className="h-3.5 w-3.5" aria-hidden />
              Download Executive Report PDF
            </button>
            <button
              type="button"
              onClick={exportCsv}
              disabled={isEmpty}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-teal-500 hover:bg-teal-50 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" aria-hidden />
              Export CSV
            </button>
          </span>
        </div>
      </section>

      {isEmpty ? (
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <InsufficientData
            what="live clinic analytics"
            action={
              userCount === 0 ? (
                <button
                  type="button"
                  onClick={() => void previewWithSeeds()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <FlaskConical className="h-3.5 w-3.5" aria-hidden />
                  Preview with 4 demo pipeline cases
                </button>
              ) : undefined
            }
          />
        </section>
      ) : (
        <>
          <section aria-label="Clinic KPIs" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiCard label="Dollars at Risk" value={formatCad(kpis.dollarsAtRisk)} tone="text-rose-700" />
            <KpiCard label="Approved / Recovered" value={formatCad(kpis.approvedRecovered)} tone="text-emerald-700" />
            <KpiCard
              label="Urgent Deadlines < 15 days"
              value={String(kpis.urgentDeadlines)}
              tone="text-amber-700"
            />
            <KpiCard label="Avg Readiness Score" value={`${kpis.avgReadiness}/100`} tone="text-teal-700" />
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section aria-label="Outcome funnel" className="rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-slate-900">Pre-Auth Outcome Funnel</h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                First-pass approval = approved ÷ (approved + denied).
              </p>
              <div className="mt-3">
                <DonutChart
                  centerValue={funnel.firstPassApprovalRate === null ? "—" : `${funnel.firstPassApprovalRate}%`}
                  centerLabel="first-pass"
                  segments={[
                    { label: "Draft", value: funnel.counts.draft, color: "#94a3b8" },
                    { label: "Ready", value: funnel.counts.ready, color: "#0d9488" },
                    { label: "Submitted", value: funnel.counts.submitted, color: "#0284c7" },
                    { label: "Approved", value: funnel.counts.approved, color: "#16a34a" },
                    { label: "Denied", value: funnel.counts.denied, color: "#dc2626" },
                  ]}
                />
              </div>
            </section>

            <section aria-label="Denial drivers" className="rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-slate-900">Denial Drivers (Live Re-lint)</h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Exact current gaps from re-running the rule engine on every open case, plus recorded denial
                codes on denied cases.
              </p>
              <div className="mt-3">
                <HBarChart
                  items={drivers.map((d) => ({
                    label: d.label,
                    value: d.count,
                    display: `${d.count} case${d.count === 1 ? "" : "s"}`,
                  }))}
                  emptyText="No denial drivers recorded — every open case is clean."
                />
              </div>
            </section>
          </div>

          <section aria-label="Dollars trend" className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="text-sm font-semibold text-slate-900">Weekly Dollars at Risk vs. Recovered</h2>
            <p className="mt-0.5 text-[11px] text-slate-500">
              At risk = non-approved cases submitted that week · Recovered = approved cases decided that week.
            </p>
            <div className="mt-3">
              <TrendChart
                labels={trend.map((p) => p.weekStart)}
                series={[
                  { label: "Dollars at risk", color: "#e11d48", values: trend.map((p) => p.atRiskCad) },
                  { label: "Recovered", color: "#16a34a", values: trend.map((p) => p.recoveredCad) },
                ]}
                formatValue={formatCad}
              />
            </div>
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section aria-label="Cycle time and compliance" className="rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-slate-900">Cycle Time &amp; Evidence Compliance</h2>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <KpiCard
                  label="Median submitted → decision"
                  value={cycle === null ? "—" : `${cycle} day${cycle === 1 ? "" : "s"}`}
                  sub={cycle === null ? "No decided cases yet" : "statusHistory first, dates as fallback"}
                />
                <KpiCard
                  label="Evidence-freshness compliance"
                  value={compliance.percent === null ? "—" : `${compliance.percent}%`}
                  sub={
                    compliance.openCount === 0
                      ? "No open cases"
                      : `${compliance.compliantCount} of ${compliance.openCount} open cases gap-free`
                  }
                  tone="text-teal-700"
                />
              </div>
              {actions.length > 0 && (
                <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Recommended actions
                  </p>
                  <ul className="mt-1 list-disc pl-4 text-xs leading-5 text-slate-700">
                    {actions.map((a) => (
                      <li key={a}>{a}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            <section aria-label="Benchmark comparison" className="rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-slate-900">My Clinic vs. Illustrative Network</h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Side by side, never blended. The network column is the fictional 15-clinic demo dataset.
              </p>
              <table className="mt-3 w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-1.5 pr-2 font-medium">Metric</th>
                    <th className="py-1.5 pr-2 font-medium">
                      <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800">
                        My clinic · live
                      </span>
                    </th>
                    <th className="py-1.5 font-medium">
                      <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                        Network · illustrative demo
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.map((row) => (
                    <tr key={row.metric} className="border-b border-slate-100">
                      <td className="py-2 pr-2 text-slate-600">{row.metric}</td>
                      <td className="py-2 pr-2 font-semibold text-slate-900">{row.mine}</td>
                      <td className="py-2 text-slate-500">{row.network}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
