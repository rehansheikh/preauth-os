"use client";

import { useMemo, useState } from "react";
import { ArrowLeftRight, Loader2, Radio, X } from "lucide-react";
import {
  buildWirePayload,
  SandboxPayerGateway,
  type PredeterminationAck,
} from "@/lib/payer/gateway";
import { useI18n } from "@/lib/i18n/LocaleProvider";
import { fmt } from "@/lib/i18n/messages";
import type { CaseInput, EvaluationResult, PolicyPack } from "@/rules/schema";

interface PayloadInspectorProps {
  open: boolean;
  onClose: () => void;
  pack: PolicyPack;
  caseInput: CaseInput;
  evaluation: EvaluationResult;
  /** Already-tokenized notes (Zero-PHI). */
  tokenizedNotes: string;
  attachmentCount: number;
}

const STATUS_TONE: Record<string, string> = {
  approved: "border-emerald-300 bg-emerald-50 text-emerald-800",
  pending_review: "border-amber-300 bg-amber-50 text-amber-800",
  rejected: "border-rose-300 bg-rose-50 text-rose-800",
};

export function PayloadInspector({
  open,
  onClose,
  pack,
  caseInput,
  evaluation,
  tokenizedNotes,
  attachmentCount,
}: PayloadInspectorProps) {
  const [ackState, setAckState] = useState<{ key: string; ack: PredeterminationAck } | null>(null);
  const [running, setRunning] = useState(false);
  const { t } = useI18n();

  const payload = useMemo(
    () =>
      open
        ? buildWirePayload(pack, caseInput, evaluation, {
            attachmentCount,
            tokenizedNotes,
          })
        : null,
    [open, pack, caseInput, evaluation, attachmentCount, tokenizedNotes],
  );

  // Guard against stale acknowledgements: an ack is only shown while the
  // payload AND its evaluation (score + verdict) are still the active ones.
  // Including the score/verdict means clicking Fix Gap on an evidence age —
  // which changes the evaluation even when the wire payload looks the same —
  // immediately invalidates any prior sandbox ack.
  const ackKey =
    payload !== null
      ? `${payload.segmentPreview}:${evaluation.readinessScore}:${evaluation.verdict}`
      : null;
  const activeAck = ackKey !== null && ackState?.key === ackKey ? ackState.ack : null;

  const runRoundTrip = async () => {
    if (!payload) return;
    setRunning(true);
    try {
      const gateway = new SandboxPayerGateway();
      const result = await gateway.submitPredetermination({
        pack,
        caseInput,
        evaluation,
        attachmentCount,
        tokenizedNotes,
      });
      setAckState({
        key: `${payload.segmentPreview}:${evaluation.readinessScore}:${evaluation.verdict}`,
        ack: result,
      });
    } finally {
      setRunning(false);
    }
  };

  if (!open || !payload) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Inspect EDI / API payload (sandbox)"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-6"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-5 py-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Radio className="h-4 w-4 text-teal-700" aria-hidden />
            {t("inspect.title")}
          </h2>
          <button
            type="button"
            aria-label={t("inspect.close")}
            onClick={onClose}
            className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-5 py-2 text-[11px] font-medium text-amber-800">
          <span>{fmt(t("inspect.banner"), { format: payload.format })}</span>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            {fmt(t("inspect.structured"), { code: payload.transactionCode })}
          </p>
          <pre className="mt-1.5 overflow-x-auto rounded-lg bg-slate-900 p-3 text-[11px] leading-5 text-teal-100">
            {JSON.stringify(payload.json, null, 2)}
          </pre>

          <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
            {t("inspect.segment")}
          </p>
          <pre className="mt-1.5 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-5 text-slate-700">
            {payload.segmentPreview}
          </pre>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={runRoundTrip}
              disabled={running}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {running ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden />
              )}
              {t("inspect.roundTrip")}
            </button>
            {activeAck && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                {activeAck.latencyMs}ms · {t("inspect.sandboxPill")}
              </span>
            )}
          </div>

          {activeAck && (
            <div className={`mt-3 rounded-lg border p-3 ${STATUS_TONE[activeAck.status]}`} role="status">
              <p className="text-sm font-semibold">
                {fmt(t("inspect.ack"), {
                  status:
                    activeAck.status === "approved"
                      ? t("inspect.statusApproved")
                      : activeAck.status === "pending_review"
                        ? t("inspect.statusPending")
                        : t("inspect.statusRejected"),
                })}
                {activeAck.denialCode ? ` (${activeAck.denialCode})` : ""} · txn {activeAck.transactionCode} · ref{" "}
                <span className="font-mono">{activeAck.referenceId}</span>
              </p>
              <p className="mt-1 text-xs">{activeAck.message}</p>
              {activeAck.approvalValidUntil && (
                <p className="mt-1 text-xs">
                  {fmt(t("inspect.validUntil"), { d: activeAck.decisionDate, e: activeAck.approvalValidUntil })}
                </p>
              )}
              <pre className="mt-2 overflow-x-auto rounded-md bg-white/70 p-2 font-mono text-[10px] leading-4 text-slate-600">
                {activeAck.responsePreview}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
