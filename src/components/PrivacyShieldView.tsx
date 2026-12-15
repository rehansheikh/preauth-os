"use client";

import { useState } from "react";
import { EyeOff, Loader2, ShieldAlert, ShieldCheck, Zap } from "lucide-react";
import type { ScrubResult } from "@/lib/phi-scrubber";
import type { PhiType } from "@/lib/phi-scrubber";
import { tokenizeSegments } from "@/lib/ui/highlight";

export interface FirewallResult {
  status: number;
  phiTypes?: PhiType[];
  latencyMs?: number;
  error?: string;
}

interface PrivacyShieldViewProps {
  rawText: string;
  scrubbed: ScrubResult;
  onFirewallTest: () => Promise<FirewallResult | null>;
}

type ViewMode = "split" | "local" | "outbound";

const TOKEN_COLORS: Record<string, string> = {
  PATIENT_NAME: "bg-violet-100 text-violet-800 border-violet-300",
  DOB: "bg-sky-100 text-sky-800 border-sky-300",
  CDCP_ID: "bg-amber-100 text-amber-800 border-amber-300",
  PHONE: "bg-emerald-100 text-emerald-800 border-emerald-300",
  EMAIL: "bg-pink-100 text-pink-800 border-pink-300",
  POSTAL_CODE: "bg-orange-100 text-orange-800 border-orange-300",
};

function tokenClass(token: string): string {
  const base = token.replace(/\]/, "").replace(/(_\d+)?$/, "");
  return TOKEN_COLORS[base] ?? "bg-slate-100 text-slate-800 border-slate-300";
}

function ScrubbedText({ text }: { text: string }) {
  return (
    <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">
      {tokenizeSegments(text).map((seg, i) =>
        seg.isToken ? (
          <mark key={i} className={`mx-0.5 rounded border px-1 py-0.5 font-mono text-xs font-semibold ${tokenClass(seg.text)}`}>
            {seg.text}
          </mark>
        ) : (
          <span key={i}>{seg.text}</span>
        ),
      )}
    </p>
  );
}

export function PrivacyShieldView({ rawText, scrubbed, onFirewallTest }: PrivacyShieldViewProps) {
  const [view, setView] = useState<ViewMode>("split");
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<FirewallResult | null>(null);

  const runTest = async () => {
    setTesting(true);
    setResult(null);
    try {
      setResult(await onFirewallTest());
    } finally {
      setTesting(false);
    }
  };

  const empty = rawText.trim() === "";
  const blocked = result?.status === 422;

  const views: { id: ViewMode; label: string }[] = [
    { id: "split", label: "Split" },
    { id: "local", label: "Local Clinic View" },
    { id: "outbound", label: "Outbound AI Payload" },
  ];

  return (
    <section aria-label="Privacy Shield inspector" className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <ShieldCheck className="h-4 w-4 text-teal-700" aria-hidden />
          Privacy Shield
        </h3>
        <div role="radiogroup" aria-label="Privacy shield view" className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
          {views.map((v) => (
            <button
              key={v.id}
              type="button"
              role="radio"
              aria-checked={view === v.id}
              onClick={() => setView(v.id)}
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                view === v.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      {empty ? (
        <p className="mt-4 text-sm text-slate-500">
          Enter patient details or load a demo scenario to see the live local → outbound transformation.
        </p>
      ) : (
        <div className={`mt-3 grid gap-3 ${view === "split" ? "lg:grid-cols-2" : ""}`}>
          {view !== "outbound" && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-rose-800">
                <EyeOff className="h-3.5 w-3.5" aria-hidden />
                Local Clinic View — Contains PHI (browser only)
              </p>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-slate-800">{rawText}</p>
            </div>
          )}
          {view !== "local" && (
            <div className="rounded-lg border border-teal-200 bg-teal-50 p-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-teal-800">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
                Outbound AI Payload — Zero-PHI Verified
              </p>
              <ScrubbedText text={scrubbed.text} />
              {Object.keys(scrubbed.vault).length > 0 && (
                <p className="mt-2 text-[11px] text-teal-700">
                  {Object.values(scrubbed.counts).reduce((a, b) => a + b, 0)} identifiers tokenized ·{" "}
                  {Object.keys(scrubbed.vault).length} unique tokens · vault stays in this browser
                </p>
              )}
            </div>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={runTest}
          disabled={testing || empty}
          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rose-700 disabled:opacity-50"
        >
          {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Zap className="h-3.5 w-3.5" aria-hidden />}
          Test Server Firewall (422)
        </button>
        <span className="text-[11px] text-slate-500">
          Sends a synthetic unredacted payload to <code className="font-mono">POST /api/lint</code> — the server
          firewall should block it.
        </span>
      </div>

      {result && (
        <div
          role="status"
          className={`mt-3 rounded-lg border p-3 text-sm ${
            blocked ? "border-rose-300 bg-rose-50 text-rose-900" : "border-amber-300 bg-amber-50 text-amber-900"
          }`}
        >
          <p className="flex items-center gap-1.5 font-semibold">
            <ShieldAlert className="h-4 w-4" aria-hidden />
            {blocked ? "HTTP 422 Blocked — unredacted PHI rejected server-side" : `HTTP ${result.status} — firewall did not trigger`}
            {result.latencyMs !== undefined && <span className="font-normal">· {result.latencyMs}ms</span>}
          </p>
          {blocked && result.phiTypes && (
            <p className="mt-1 text-xs">
              Detected identifier types (values never echoed):{" "}
              {result.phiTypes.map((t) => (
                <code key={t} className="mx-0.5 rounded bg-white/70 px-1 py-0.5 font-mono">
                  {t}
                </code>
              ))}
            </p>
          )}
          {!blocked && (
            <p className="mt-1 text-xs">
              Expected a 422 for an unredacted payload — check the API route or try again with PHI present.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
