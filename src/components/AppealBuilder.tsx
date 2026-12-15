"use client";

import { useMemo, useState } from "react";
import {
  AlarmClock,
  Check,
  Copy,
  FileText,
  Loader2,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { restorePhi } from "@/lib/phi-scrubber";
import { appealDeadline } from "@/rules/engine";
import { daysRemaining, scrubAppealPayload } from "@/lib/ui/appeal-utils";
import { latencyPill } from "@/lib/ui/format";
import { downloadPdf, generateAppealLetterPdf } from "@/lib/pdf-generator";
import type { Studio } from "@/lib/ui/use-studio";

interface DenialOption {
  id: string;
  label: string;
  code?: string;
  reason: string;
  explanation: string;
}

const DENIAL_OPTIONS: DenialOption[] = [
  {
    id: "N05",
    label: "N05 — Excluded service (e.g. implant crown)",
    code: "N05",
    reason: "Implant-supported crowns are not an eligible benefit under the plan.",
    explanation:
      "The payer treats implant crowns as a hard exclusion: no pre-authorization pathway exists for them. A reconsideration can still ask the reviewer to confirm whether an alternative covered service (e.g. a removable partial) or an exceptional-circumstances review is available — but the implant itself will not be covered.",
  },
  {
    id: "incomplete-radiographs",
    label: "Incomplete / unreadable radiographs",
    reason: "Submitted radiographs were incomplete or unreadable for adjudication.",
    explanation:
      "This is a documentation denial, not a coverage denial. The fix is to retake or re-export the image so the tooth in question is clearly visible, confirm the image is less than 12 months old, and resubmit with the reconsideration request.",
  },
  {
    id: "missing-perio",
    label: "Missing 6-point periodontal chart",
    reason: "A current 6-point periodontal chart was not included with the request.",
    explanation:
      "The payer requires a full-mouth 6-point chart taken within the last 12 months for periodontal and prosthodontic requests. Charting at the recall visit usually satisfies this — attach the chart and cite the recency requirement in the letter.",
  },
  {
    id: "frequency",
    label: "Frequency limit exceeded",
    reason: "The requested service exceeds the plan's frequency limitation.",
    explanation:
      "The plan caps how often a service is covered (e.g. 1 crown per tooth per 8 years, 4 crowns per patient per 10 years). If the prior service fell outside the window, show the dates; if the patient genuinely exceeds the cap, ask about an alternative covered service instead.",
  },
];

export function AppealBuilder({ studio }: { studio: Studio }) {
  const { pack, caseInput, rawText, patient, activeSeedAppeal } = studio;
  // Seeded from the loaded case's appeal metadata when present (e.g. the
  // N05 demo denial). The panel is keyed on caseKey, so it re-initializes
  // whenever the case is replaced.
  const [pick, setPick] = useState<DenialOption | null>(
    activeSeedAppeal?.denialCode === "N05"
      ? (DENIAL_OPTIONS.find((o) => o.id === "N05") ?? DENIAL_OPTIONS[0])
      : DENIAL_OPTIONS[0],
  );
  const [customReason, setCustomReason] = useState("");
  const [decisionDate, setDecisionDate] = useState(activeSeedAppeal?.decisionDate ?? "");
  const [letter, setLetter] = useState("");
  const [letterAi, setLetterAi] = useState<{ provider: string; latencyMs: number } | null>(null);
  const [deadline, setDeadline] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const denialReason = customReason.trim() !== "" ? customReason.trim() : (pick?.reason ?? "");

  const countdown = useMemo(() => {
    if (!decisionDate) return null;
    try {
      const dl = appealDeadline(pack, decisionDate);
      const today = new Date().toISOString().slice(0, 10);
      return { deadline: dl, days: daysRemaining(dl, today) };
    } catch {
      return null;
    }
  }, [decisionDate, pack]);

  const generateLetter = async () => {
    if (!denialReason || !decisionDate) return;
    setLoading(true);
    setError(null);
    try {
      // Scrub notes + denial reason as ONE payload so token indices are
      // unique across both, then send the de-identified parts.
      const scrub = scrubAppealPayload(rawText, denialReason, patient.name ? [patient.name] : []);
      const res = await fetch("/api/appeal", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          case: caseInput,
          notes: scrub.notesText,
          denialReason: scrub.denialText,
          denialCode: pick?.code,
          decisionDate,
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        letter?: string;
        appeal?: { deadline: string };
        ai?: { provider: string; latencyMs: number };
        message?: string;
        error?: string;
      } | null;
      if (!res.ok || body?.letter === undefined || !body?.ai) {
        setError(body?.message ?? body?.error ?? `Request failed (HTTP ${res.status}).`);
        return;
      }
      setLetterAi(body.ai);
      setDeadline(body.appeal?.deadline ?? null);
      // Re-hydrate with the single merged vault — collision-free.
      setLetter(restorePhi(body.letter, scrub.vault));
    } catch {
      setError("Network error — could not reach /api/appeal.");
    } finally {
      setLoading(false);
    }
  };

  const copyLetter = async () => {
    if (!letter) return;
    try {
      await navigator.clipboard.writeText(letter);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable — user can select the text manually */
    }
  };

  const downloadLetterPdf = () => {
    if (!letter || !decisionDate) return;
    const doc = generateAppealLetterPdf({
      pack,
      patient: { name: patient.name, memberId: patient.memberId },
      letter,
      decisionDate,
      deadline: deadline ?? appealDeadline(pack, decisionDate),
    });
    downloadPdf(doc, "preauthos-reconsideration-letter.pdf");
  };

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h1 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <FileText className="h-4 w-4 text-teal-700" aria-hidden />
          Denial Decoder & {pack.appeal.windowDays}-Day Appeal Builder
        </h1>
        <p className="mt-0.5 text-xs text-slate-500">
          Decodes the payer&apos;s reason into plain English, tracks the reconsideration window, and drafts the letter
          from your active Readiness Studio case.
        </p>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="text-xs font-medium text-slate-600">Quick-pick denial reason</p>
            <div role="radiogroup" aria-label="Denial reason" className="mt-1.5 flex flex-col gap-1.5">
              {DENIAL_OPTIONS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  role="radio"
                  aria-checked={pick?.id === o.id}
                  onClick={() => {
                    setPick(o);
                    setCustomReason("");
                  }}
                  className={`rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                    pick?.id === o.id
                      ? "border-teal-600 bg-teal-50 text-teal-900"
                      : "border-slate-200 bg-white text-slate-700 hover:border-teal-400 hover:bg-teal-50/40"
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <div className="mt-3">
              <label htmlFor="custom-denial" className="text-xs font-medium text-slate-600">
                …or paste the rejection text
              </label>
              <textarea
                id="custom-denial"
                rows={3}
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                placeholder="Paste the payer's denial explanation here (it is scrubbed before leaving the browser)"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm leading-5 text-slate-800 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <div>
              <label htmlFor="decision-date" className="text-xs font-medium text-slate-600">
                Decision date
              </label>
              <input
                id="decision-date"
                type="date"
                value={decisionDate}
                onChange={(e) => setDecisionDate(e.target.value)}
                className="mt-1 h-9 w-44 rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
              />
            </div>

            {countdown && (
              <div
                role="status"
                className={`flex items-center gap-2 rounded-lg border p-3 ${
                  countdown.days < 0
                    ? "border-rose-300 bg-rose-50 text-rose-800"
                    : countdown.days <= 7
                      ? "border-amber-300 bg-amber-50 text-amber-800"
                      : "border-teal-200 bg-teal-50 text-teal-800"
                }`}
              >
                <AlarmClock className="h-4 w-4 shrink-0" aria-hidden />
                <p className="text-xs font-semibold">
                  {countdown.days < 0
                    ? `OVERDUE — the ${pack.appeal.windowDays}-day window closed ${-countdown.days} day(s) ago.`
                    : `Reconsideration deadline: ${countdown.deadline} — ${countdown.days} day(s) left of the ${pack.appeal.windowDays}-day window.`}
                </p>
              </div>
            )}

            {pick && customReason.trim() === "" && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Plain-English decoder
                </p>
                <p className="mt-1 text-xs leading-5 text-slate-700">{pick.explanation}</p>
              </div>
            )}
          </div>
        </div>
      </section>

      <section aria-label="Reconsideration letter" className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Reconsideration letter</h2>
          <div className="flex flex-wrap items-center gap-2">
            {letterAi && !loading && (
              <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-800">
                {latencyPill(letterAi)}
              </span>
            )}
            <button
              type="button"
              onClick={generateLetter}
              disabled={loading || !denialReason || !decisionDate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Sparkles className="h-3.5 w-3.5" aria-hidden />}
              Generate Reconsideration Letter
            </button>
          </div>
        </div>
        {!decisionDate && (
          <p className="mt-2 text-xs text-slate-500">Pick a decision date to enable generation and the deadline countdown.</p>
        )}
        {error && (
          <p role="alert" className="mt-2 flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            <TriangleAlert className="h-3.5 w-3.5" aria-hidden />
            {error}
          </p>
        )}

        {letter && (
          <div className="mt-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-600">Letter — re-hydrated locally, editable</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={copyLetter}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                >
                  {copied ? <Check className="h-3 w-3" aria-hidden /> : <Copy className="h-3 w-3" aria-hidden />}
                  {copied ? "Copied" : "Copy"}
                </button>
                <button
                  type="button"
                  onClick={downloadLetterPdf}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                >
                  <FileText className="h-3 w-3" aria-hidden />
                  Download PDF
                </button>
              </div>
            </div>
            <textarea
              rows={14}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm leading-6 text-slate-800 focus:border-teal-600 focus:outline-none"
              value={letter}
              onChange={(e) => setLetter(e.target.value)}
            />
          </div>
        )}
      </section>
    </div>
  );
}
