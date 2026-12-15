"use client";

import { useState } from "react";
import { EyeOff, Loader2, ShieldAlert, ShieldCheck, Zap } from "lucide-react";
import type { ScrubResult } from "@/lib/phi-scrubber";
import type { PhiType } from "@/lib/phi-scrubber";
import { tokenClass, tokenizeSegments } from "@/lib/ui/highlight";
import { useI18n } from "@/lib/i18n/LocaleProvider";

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
  /** Front-desk privacy screen: blurs the PHI-containing local pane. */
  phiBlurred?: boolean;
}

type ViewMode = "split" | "local" | "outbound";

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

export function PrivacyShieldView({ rawText, scrubbed, onFirewallTest, phiBlurred = false }: PrivacyShieldViewProps) {
  const { t } = useI18n();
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
    { id: "split", label: t("shield.viewSplit") },
    { id: "local", label: t("shield.viewLocal") },
    { id: "outbound", label: t("shield.viewOutbound") },
  ];

  return (
    <section aria-label="Privacy Shield inspector" className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <ShieldCheck className="h-4 w-4 text-teal-700" aria-hidden />
          {t("shield.title")}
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
        <p className="mt-4 text-sm text-slate-500">{t("shield.empty")}</p>
      ) : (
        <div className={`mt-3 grid gap-3 ${view === "split" ? "lg:grid-cols-2" : ""}`}>
          {view !== "outbound" && (
            <div className="relative rounded-lg border border-rose-200 bg-rose-50 p-3">
              {phiBlurred && (
                <span className="absolute right-2 top-2 z-10 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                  {t("privacy.active")}
                </span>
              )}
              <div className={phiBlurred ? "blur-sm select-none" : ""}>
                <p className="flex items-center gap-1.5 text-xs font-semibold text-rose-800">
                  <EyeOff className="h-3.5 w-3.5" aria-hidden />
                  {t("shield.localHeading")}
                </p>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-slate-800">{rawText}</p>
              </div>
            </div>
          )}
          {view !== "local" && (
            <div className="rounded-lg border border-teal-200 bg-teal-50 p-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-teal-800">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
                {t("shield.outboundHeading")}
              </p>
              <ScrubbedText text={scrubbed.text} />
              {Object.keys(scrubbed.vault).length > 0 && (
                <p className="mt-2 text-[11px] text-teal-700">
                  {Object.values(scrubbed.counts).reduce((a, b) => a + b, 0)} {t("shield.identifiersTokenized")} ·{" "}
                  {Object.keys(scrubbed.vault).length} {t("shield.uniqueTokens")}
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
          {t("shield.testFirewall")}
        </button>
        <span className="text-[11px] text-slate-500">{t("shield.firewallCaption")}</span>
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
            {blocked ? t("shield.blocked422") : `HTTP ${result.status}`}
            {result.latencyMs !== undefined && <span className="font-normal">· {result.latencyMs}ms</span>}
          </p>
          {blocked && result.phiTypes && (
            <p className="mt-1 text-xs">
              {t("shield.detectedTypes")}{" "}
              {result.phiTypes.map((t) => (
                <code key={t} className="mx-0.5 rounded bg-white/70 px-1 py-0.5 font-mono">
                  {t}
                </code>
              ))}
            </p>
          )}
          {!blocked && <p className="mt-1 text-xs">{t("shield.noFirewall")}</p>}
        </div>
      )}
    </section>
  );
}
