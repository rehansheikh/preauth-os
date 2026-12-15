"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlarmClock,
  Ban,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  Loader2,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { LocalBrowserStorageAdapter, type PipelineStatus, type StoredCase } from "@/lib/storage/adapter";
import {
  appealDaysRemaining,
  clearPipelineData,
  ensurePipelineSeeded,
  nextStatuses,
  pipelineKpis,
  readinessScoreFor,
  resetDemoPipeline,
  validityDaysRemaining,
  withStatusHistory,
} from "@/lib/tracker/pipeline";
import { formatCad } from "@/lib/copay-calculator";
import { useI18n } from "@/lib/i18n/LocaleProvider";
import { fmt } from "@/lib/i18n/messages";
import type { MessageKey } from "@/lib/i18n/messages";
import type { Studio } from "@/lib/ui/use-studio";

const STATUS_KEYS: Record<PipelineStatus, MessageKey> = {
  draft: "status.draft",
  ready: "status.ready",
  submitted: "status.submitted",
  approved: "status.approved",
  denied: "status.denied",
};

const STATUS_TONE: Record<PipelineStatus, string> = {
  draft: "border-slate-300 bg-slate-50 text-slate-600",
  ready: "border-teal-300 bg-teal-50 text-teal-800",
  submitted: "border-sky-300 bg-sky-50 text-sky-800",
  approved: "border-emerald-300 bg-emerald-50 text-emerald-800",
  denied: "border-rose-300 bg-rose-50 text-rose-800",
};

interface PipelineTrackerProps {
  studio: Studio;
  onOpenAppeals: () => void;
}

export function PipelineTracker({ studio, onOpenAppeals }: PipelineTrackerProps) {
  const { t } = useI18n();
  // The flag store must be the same storage the cases live in.
  const store = typeof window !== "undefined" ? window.localStorage : undefined;
  const adapter = useMemo(() => new LocalBrowserStorageAdapter(store), [store]);
  const [records, setRecords] = useState<StoredCase[]>([]);
  const [booted, setBooted] = useState(false);
  const [filter, setFilter] = useState<PipelineStatus | "all">("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  useEffect(() => {
    void (async () => {
      // Seeds the demo pipeline exactly once (skipped forever once the user
      // clears all local data).
      await ensurePipelineSeeded(adapter, store);
      setRecords(await adapter.list());
      setBooted(true);
    })();
  }, [adapter, store]);

  const refresh = async () => setRecords(await adapter.list());

  const transition = async (record: StoredCase, status: PipelineStatus) => {
    setBusyId(record.id);
    try {
      const now = new Date().toISOString();
      await adapter.save({
        ...withStatusHistory(record, status, now),
        ...(status === "submitted" && !record.submittedAt ? { submittedAt: now.slice(0, 10) } : {}),
        ...(status === "approved" || status === "denied"
          ? { decisionDate: now.slice(0, 10) }
          : {}),
        ...(status === "denied" && !record.denialCode
          ? { denialCode: readinessScoreFor(record) === 0 ? "N05" : "CUSTOM" }
          : {}),
      });
      await refresh();
    } finally {
      setBusyId(null);
    }
  };

  const openInAppeals = (record: StoredCase) => {
    studio.loadStoredCase(record);
    onOpenAppeals();
  };

  const resetDemo = async () => {
    await resetDemoPipeline(adapter, store);
    await refresh();
  };

  const clearAll = async () => {
    await clearPipelineData(adapter, store);
    await refresh();
  };

  const visible = filter === "all" ? records : records.filter((r) => r.status === filter);
  const kpis = pipelineKpis(records, todayIso);

  const kpiCards: { label: MessageKey; value: string; icon: typeof ShieldAlert; tone: string }[] = [
    { label: "tracker.kpiAtRisk", value: formatCad(kpis.dollarsAtRisk), icon: ShieldAlert, tone: "text-rose-700" },
    { label: "tracker.kpiRecovered", value: formatCad(kpis.approvedRecovered), icon: CheckCircle2, tone: "text-emerald-700" },
    { label: "tracker.kpiUrgent", value: String(kpis.urgentDeadlines), icon: AlarmClock, tone: "text-amber-700" },
    { label: "tracker.kpiAvg", value: `${kpis.avgReadiness}/100`, icon: ClipboardList, tone: "text-teal-700" },
  ];

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <ClipboardList className="h-4 w-4 text-teal-700" aria-hidden />
            {t("tracker.title")}
          </h1>
          <p className="text-[11px] text-slate-500">{t("tracker.storageNote")}</p>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {kpiCards.map(({ label, value, icon: Icon, tone }) => (
            <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <Icon className={`h-3.5 w-3.5 ${tone}`} aria-hidden />
                {t(label)}
              </p>
              <p className={`mt-1 text-lg font-bold ${tone}`}>{booted ? value : "…"}</p>
            </div>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {(["all", "draft", "ready", "submitted", "approved", "denied"] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={filter === s}
              onClick={() => setFilter(s)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                filter === s
                  ? "border-slate-800 bg-slate-800 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-400"
              }`}
            >
              {s === "all" ? t("common.all") : t(STATUS_KEYS[s])}
              {s !== "all" && ` (${records.filter((r) => r.status === s).length})`}
            </button>
          ))}
          <span className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => void resetDemo()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              {t("tracker.resetDemo")}
            </button>
            <button
              type="button"
              onClick={() => void clearAll()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
              {t("tracker.clearAll")}
            </button>
          </span>
        </div>
      </section>

      <section aria-label="Pipeline cases" className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        {!booted ? (
          <p className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {t("tracker.loading")}
          </p>
        ) : visible.length === 0 ? (
          <p className="p-6 text-sm text-slate-500">{t("tracker.empty")}</p>
        ) : (
          <table className="w-full min-w-[880px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="px-4 py-2.5 font-medium">{t("tracker.colCase")}</th>
                <th className="px-3 py-2.5 font-medium">{t("tracker.colStatus")}</th>
                <th className="px-3 py-2.5 font-medium">{t("tracker.colValue")}</th>
                <th className="px-3 py-2.5 font-medium">{t("tracker.colReadiness")}</th>
                <th className="px-3 py-2.5 font-medium">{t("tracker.colDeadline")}</th>
                <th className="px-3 py-2.5 font-medium">{t("tracker.colAdvance")}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => {
                const validity = validityDaysRemaining(r, todayIso);
                const appeal = appealDaysRemaining(r, todayIso);
                const score = readinessScoreFor(r);
                const nexts = nextStatuses(r.status);
                return (
                  <tr key={r.id} className="border-b border-slate-100 align-middle">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-800">{r.title}</p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {r.payerRef ? `${t("tracker.ref")} ${r.payerRef}` : `updated ${r.updatedAt.slice(0, 10)}`}
                        {r.submittedAt ? ` · ${t("tracker.submitted")} ${r.submittedAt}` : ""}
                        {r.decisionDate ? ` · ${t("tracker.decision")} ${r.decisionDate}` : ""}
                      </p>
                    </td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-semibold ${STATUS_TONE[r.status]}`}>
                        {r.status === "denied" ? <Ban className="h-3 w-3" aria-hidden /> : r.status === "approved" ? <CheckCircle2 className="h-3 w-3" aria-hidden /> : null}
                        {t(STATUS_KEYS[r.status])}
                        {r.denialCode ? ` · ${r.denialCode}` : ""}
                      </span>
                    </td>
                    <td className="px-3 py-3 font-semibold text-slate-700">{formatCad(r.estimatedValueCad)}</td>
                    <td className="px-3 py-3 text-slate-600">{score !== null ? `${score}/100` : "—"}</td>
                    <td className="px-3 py-3">
                      {validity !== null && (
                        <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium ${validity < 0 ? "bg-rose-100 text-rose-800" : validity < 15 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}>
                          <Clock className="h-3 w-3" aria-hidden />
                          {validity < 0
                            ? fmt(t("tracker.validityExpired"), { n: Math.abs(validity) })
                            : fmt(t("tracker.validity"), { n: validity })}
                        </span>
                      )}
                      {appeal !== null && (
                        <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium ${appeal < 0 ? "bg-rose-100 text-rose-800" : appeal < 15 ? "bg-rose-100 text-rose-800" : "bg-amber-100 text-amber-800"}`}>
                          <AlarmClock className="h-3 w-3" aria-hidden />
                          {appeal < 0
                            ? fmt(t("tracker.appealExpired"), { n: Math.abs(appeal) })
                            : fmt(t("tracker.appealLeft"), { n: appeal })}
                        </span>
                      )}
                      {validity === null && appeal === null && <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {nexts.map((n) => (
                          <button
                            key={n}
                            type="button"
                            disabled={busyId === r.id}
                            onClick={() => void transition(r, n)}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold transition-colors disabled:opacity-50 ${
                              n === "approved"
                                ? "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                                : n === "denied"
                                  ? "border-rose-200 text-rose-700 hover:bg-rose-50"
                                  : n === "submitted"
                                    ? "border-sky-200 text-sky-700 hover:bg-sky-50"
                                    : "border-slate-200 text-slate-600 hover:bg-slate-100"
                            }`}
                          >
                            {n === "submitted" ? <Send className="h-3 w-3" aria-hidden /> : null}
                            {n === "approved" || n === "denied" ? <FileText className="h-3 w-3" aria-hidden /> : null}
                            {t("tracker.mark")} {t(STATUS_KEYS[n])}
                          </button>
                        ))}
                        {r.status === "denied" && (
                          <button
                            type="button"
                            onClick={() => openInAppeals(r)}
                            className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2 py-1 font-semibold text-white hover:bg-teal-800"
                          >
                            <ShieldCheck className="h-3 w-3" aria-hidden />
                            {t("tracker.openAppeals")}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
