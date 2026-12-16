"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FileDown,
  Info,
  Loader2,
  Lock,
  Mic,
  Play,
  Radio,
  RotateCcw,
  Server,
  Sparkles,
  XCircle,
} from "lucide-react";
import { restorePhi } from "@/lib/phi-scrubber";
import { CROWN_CODES } from "@/lib/ui/case-input";
import { FRESH_AGE_MONTHS } from "@/lib/ui/fix-gap";
import { latencyPill, verdictMeta } from "@/lib/ui/format";
import { crownCodeFor, toothByNumber } from "@/lib/ui/odontogram";
import { useDictation } from "@/lib/ui/use-dictation";
import { downloadPdf, generateSubmissionPacketPdf } from "@/lib/pdf-generator";
import { useI18n } from "@/lib/i18n/LocaleProvider";
import type { MessageKey } from "@/lib/i18n/messages";
import { LocalBrowserStorageAdapter } from "@/lib/storage/adapter";
import {
  deidentifiedTitle,
  ensurePipelineSeeded,
  estimatedValueCadFor,
} from "@/lib/tracker/pipeline";
import type { EvidenceKind, EvaluationItem, ItemStatus, PolicyPack } from "@/rules/schema";
import type { Studio } from "@/lib/ui/use-studio";
import { Odontogram } from "@/components/Odontogram";
import { PrivacyShieldView, type FirewallResult } from "@/components/PrivacyShieldView";
import { AttachmentUploader } from "@/components/AttachmentUploader";
import { PayloadInspector } from "@/components/PayloadInspector";

const ROLE_HINTS: Record<Studio["role"], MessageKey> = {
  dentist: "roleHint.dentist",
  "front-desk": "roleHint.frontDesk",
  "dso-hq": "roleHint.dso",
};

/** Evidence-kind → i18n key (all six kinds exist in the catalog). */
const EVIDENCE_LABEL_KEYS: Record<EvidenceKind, MessageKey> = {
  radiograph: "evidence.radiograph",
  perio_chart_6pt: "evidence.perio_chart_6pt",
  treatment_plan: "evidence.treatment_plan",
  assessment_report: "evidence.assessment_report",
  intraoral_photo: "evidence.intraoral_photo",
  referral: "evidence.referral",
  clinical_narrative: "evidence.clinical_narrative",
};

/** Fix-gap label per evidence kind. */
const FIXGAP_LABEL_KEYS: Partial<Record<EvidenceKind, MessageKey>> = {
  radiograph: "fixgap.radiograph",
  perio_chart_6pt: "fixgap.perio_chart_6pt",
};

const STATUS_ICON: Record<ItemStatus, typeof CheckCircle2> = {
  pass: CheckCircle2,
  warn: AlertTriangle,
  fail: XCircle,
  info: Info,
};

const STATUS_TEXT: Record<ItemStatus, string> = {
  pass: "text-emerald-600",
  warn: "text-amber-600",
  fail: "text-rose-600",
  info: "text-slate-400",
};

const TONE_COLOR: Record<"green" | "amber" | "red" | "teal", string> = {
  green: "#16a34a",
  amber: "#d97706",
  red: "#dc2626",
  teal: "#0d9488",
};

function ScoreGauge({ score, tone }: { score: number; tone: keyof typeof TONE_COLOR }) {
  const r = 48;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 120 120" className="h-28 w-28 shrink-0" role="img" aria-label={`Readiness score ${score} of 100`}>
      <circle cx="60" cy="60" r={r} fill="none" stroke="#e2e8f0" strokeWidth="10" />
      <circle
        cx="60"
        cy="60"
        r={r}
        fill="none"
        stroke={TONE_COLOR[tone]}
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={`${(Math.max(0, Math.min(100, score)) / 100) * c} ${c}`}
        transform="rotate(-90 60 60)"
      />
      <text x="60" y="67" textAnchor="middle" fontSize="28" fontWeight="700" fill="#0f172a">
        {score}
      </text>
    </svg>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="text-xs font-medium text-slate-600">
        {label}
      </label>
      {children}
    </div>
  );
}

const inputClass =
  "h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none";

async function post(path: string, body: unknown): Promise<Response> {
  return fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function ChecklistItem({
  item,
  onFixGap,
}: {
  item: EvaluationItem;
  onFixGap: (kind: EvidenceKind) => void;
}) {
  const { t } = useI18n();
  const Icon = STATUS_ICON[item.status];
  const fixable = item.rule === "evidence" && item.status === "fail" && item.evidenceKind !== undefined;
  const fixLabel = item.evidenceKind
    ? t(FIXGAP_LABEL_KEYS[item.evidenceKind] ?? "fixgap.generic")
    : "";
  return (
    <li className="flex gap-2 py-1.5">
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${STATUS_TEXT[item.status]}`} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-5 text-slate-700">
          <span className="mr-1.5 rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
            {item.procedureCode}
            {item.site ? ` · ${item.site}` : ""}
          </span>
          {item.message}
        </p>
        {item.citation && (
          <p className="mt-0.5 font-mono text-[11px] leading-4 text-slate-400">{item.citation.ref}</p>
        )}
        {fixable && (
          <button
            type="button"
            onClick={() => onFixGap(item.evidenceKind as EvidenceKind)}
            className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-teal-700 px-2 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-teal-800"
          >
            <Sparkles className="h-3 w-3" aria-hidden />
            {t("fixgap.prefix")} {fixLabel}
          </button>
        )}
      </div>
    </li>
  );
}

export function ReadinessStudio({ studio, phiBlurred = false }: { studio: Studio; phiBlurred?: boolean }) {
  const { state, pack, evaluation, scrubbed, rawText } = studio;
  const { t, locale } = useI18n();

  const dictation = useDictation((text) =>
    studio.patch({ notes: state.notes ? `${state.notes} ${text}` : text }),
  );

  const meta = verdictMeta(evaluation.verdict);

  /**
   * Sets the primary site and moves linked procedure lines that shared the
   * previous site along with it (e.g. core + crown on the same tooth).
   */
  const setSite = (site: string) => {
    const prev = state.site;
    studio.patch({
      site,
      linkedProcedures:
        prev !== ""
          ? state.linkedProcedures.map((l) => (l.site === prev ? { ...l, site } : l))
          : state.linkedProcedures,
    });
  };

  const crownHistory = useMemo(
    () =>
      state.history
        .filter((h) => CROWN_CODES.has(h.code))
        .map((h) => ({ site: h.site, monthsAgo: h.monthsAgo })),
    [state.history],
  );

  const implantSites = useMemo(
    () =>
      state.history
        .filter((h) => pack.exclusions.some((e) => e.codes.includes(h.code)))
        .map((h) => h.site),
    [state.history, pack],
  );

  const toggleCrown = (site: string) => {
    const existing = state.history.find((h) => h.site === site && CROWN_CODES.has(h.code));
    if (existing) {
      studio.patch({ history: state.history.filter((h) => h !== existing) });
    } else {
      const code = crownCodeFor(pack.codeSystem) ?? "27201";
      studio.patch({ history: [...state.history, { code, site, monthsAgo: 60, quantity: 1 }] });
    }
  };

  const toggleImplant = (site: string) => {
    const code = pack.exclusions[0]?.codes[0];
    if (!code) return;
    const existing = state.history.find((h) => h.site === site && h.code === code);
    if (existing) {
      studio.patch({ history: state.history.filter((h) => h !== existing) });
    } else {
      studio.patch({ history: [...state.history, { code, site, monthsAgo: 24, quantity: 1 }] });
    }
  };

  const toggleMissing = (site: string) => {
    studio.patch({
      missingTeeth: state.missingTeeth.includes(site)
        ? state.missingTeeth.filter((s) => s !== site)
        : [...state.missingTeeth, site],
    });
  };

  const testFirewall = async (): Promise<FirewallResult | null> => {
    try {
      const res = await post("/api/lint", { case: studio.caseInput, note: rawText });
      const body = (await res.json()) as { phiTypes?: FirewallResult["phiTypes"]; latencyMs?: number };
      return { status: res.status, phiTypes: body.phiTypes, latencyMs: body.latencyMs };
    } catch {
      return { status: 0, error: "network" };
    }
  };

  // Stable enum group keys — never locale-dependent strings, so the optgroup
  // filter works identically in EN and FR; only the <optgroup label> is
  // translated at render time.
  const procedureOptions = (p: PolicyPack) => [
    ...p.procedures.map((proc) => ({
      value: proc.code,
      label: `${proc.code} — ${proc.description}`,
      group: "covered" as const,
    })),
    ...p.exclusions.flatMap((ex) =>
      ex.codes.map((code) => ({
        value: code,
        label: `${code} — ${ex.label} (${ex.id})`,
        group: "excluded" as const,
      })),
    ),
  ];
  const procOptions = procedureOptions(pack);

  return (
    <div className="flex flex-col gap-4">
      {/* Demo scenarios */}
      <section aria-label="Demo scenarios" className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-500">{t("studio.demos")}</span>
        {studio.seedCases.map((seed) => (
          <button
            key={seed.id}
            type="button"
            onClick={() => studio.loadSeed(seed.id)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-teal-500 hover:bg-teal-50 hover:text-teal-800"
          >
            <Play className="h-3 w-3" aria-hidden />
            {seed.title}
          </button>
        ))}
        <button
          type="button"
          onClick={studio.reset}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100"
        >
          <RotateCcw className="h-3 w-3" aria-hidden />
          {t("studio.newCase")}
        </button>
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {/* LEFT — Clinical input */}
        <section aria-label="Clinical input" className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">{t("studio.title")}</h2>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
              {t(ROLE_HINTS[studio.role])}
            </span>
          </div>

          <div className="relative mt-4">
            {phiBlurred && (
              <span className="absolute -top-2 right-2 z-10 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                {t("privacy.active")}
              </span>
            )}
            <div className={`rounded-lg border border-slate-200 bg-slate-50 p-3 ${phiBlurred ? "blur-sm select-none" : ""}`}>
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <Lock className="h-3 w-3" aria-hidden />
              {t("studio.identifiers")}
            </p>
            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label={t("studio.fieldName")} htmlFor="p-name">
                <input id="p-name" className={inputClass} value={studio.patient.name}
                  onChange={(e) => studio.setPatient({ name: e.target.value })} autoComplete="off" />
              </Field>
              <Field label={t("studio.fieldDob")} htmlFor="p-dob">
                <input id="p-dob" type="date" className={inputClass} value={studio.patient.dob}
                  onChange={(e) => studio.setPatient({ dob: e.target.value })} />
              </Field>
              <Field label={t("studio.fieldId")} htmlFor="p-id">
                <input id="p-id" className={inputClass} value={studio.patient.memberId}
                  onChange={(e) => studio.setPatient({ memberId: e.target.value })} autoComplete="off" />
              </Field>
              <Field label={t("studio.fieldPhone")} htmlFor="p-phone">
                <input id="p-phone" type="tel" className={inputClass} value={studio.patient.phone}
                  onChange={(e) => studio.setPatient({ phone: e.target.value })} autoComplete="off" />
              </Field>
              <Field label={t("studio.fieldPostal")} htmlFor="p-postal">
                <input id="p-postal" className={inputClass} value={studio.patient.postal}
                  onChange={(e) => studio.setPatient({ postal: e.target.value })} autoComplete="off" />
              </Field>
            </div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field label={t("studio.fieldAge")} htmlFor="p-age">
              <input id="p-age" type="number" min={0} max={120} className={inputClass} value={state.patientAge}
                onChange={(e) => studio.patch({ patientAge: Number(e.target.value) || 0 })} />
            </Field>
            <Field label={t("studio.fieldQty")} htmlFor="p-qty">
              <input id="p-qty" type="number" min={1} max={50} className={inputClass} value={state.quantity}
                onChange={(e) => studio.patch({ quantity: Math.max(1, Number(e.target.value) || 1) })} />
            </Field>
            <Field label={t("studio.fieldTier")} htmlFor="p-tier">
              <select id="p-tier" className={inputClass} value={state.copayTierId}
                onChange={(e) => studio.patch({ copayTierId: e.target.value })}>
                {pack.copayTiers.map((t) => (
                  <option key={t.id} value={t.id}>{t.copayPercent}% — {t.id}</option>
                ))}
              </select>
            </Field>
          </div>

          <div className="mt-3">
            <Field label={t("studio.fieldProcedure")} htmlFor="p-proc">
              <select id="p-proc" className={inputClass} value={state.procedureCode}
                onChange={(e) => studio.patch({ procedureCode: e.target.value })}>
                {(["covered", "excluded"] as const).map((group) => {
                  const options = procOptions.filter((o) => o.group === group);
                  if (options.length === 0) return null;
                  return (
                    <optgroup key={group} label={t(group === "covered" ? "studio.groupCovered" : "studio.groupExcluded")}>
                      {options.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </optgroup>
                  );
                })}
              </select>
            </Field>
            {state.linkedProcedures.length > 0 && (
              <div className="mt-2">
                <p className="text-xs font-medium text-slate-600">{t("studio.linked")}</p>
                <ul className="mt-1.5 flex flex-wrap gap-1.5">
                  {state.linkedProcedures.map((l, i) => (
                    <li key={`${l.code}-${i}`}
                      className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] ${
                        l.enabled
                          ? "border-teal-300 bg-teal-50 text-teal-800"
                          : "border-slate-200 bg-slate-50 text-slate-400 line-through"
                      }`}>
                      <button
                        type="button"
                        aria-pressed={l.enabled}
                        aria-label={`${l.enabled ? "Exclude" : "Include"} linked procedure ${l.code}`}
                        onClick={() =>
                          studio.patch({
                            linkedProcedures: state.linkedProcedures.map((x, j) =>
                              j === i ? { ...x, enabled: !x.enabled } : x,
                            ),
                          })
                        }
                        className="rounded-full p-0.5 hover:bg-white/70"
                      >
                        {l.enabled ? <Eye className="h-3 w-3" aria-hidden /> : <EyeOff className="h-3 w-3" aria-hidden />}
                      </button>
                      <span className="font-mono font-semibold">{l.code}</span>
                      <span>{pack.procedures.find((p) => p.code === l.code)?.description ?? "procedure"}</span>
                      {l.site && <span>· {toothByNumber(l.site)?.label ?? l.site}</span>}
                      <button
                        type="button"
                        aria-label={`Remove linked procedure ${l.code}`}
                        onClick={() =>
                          studio.patch({
                            linkedProcedures: state.linkedProcedures.filter((_, j) => j !== i),
                          })
                        }
                        className="rounded-full p-0.5 text-slate-400 hover:bg-white/70 hover:text-slate-700"
                      >
                        <XCircle className="h-3 w-3" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="mt-4">
            <Odontogram
              pack={pack}
              selectedSite={state.site}
              onSelectSite={setSite}
              crownHistory={crownHistory}
              implantSites={implantSites}
              missingTeeth={state.missingTeeth}
              onToggleCrown={toggleCrown}
              onToggleImplant={toggleImplant}
              onToggleMissing={toggleMissing}
            />
            <div className="mt-3">
              <Field label={t("studio.site")} htmlFor="p-site">
                <input id="p-site" className={inputClass} value={state.site} placeholder="e.g. 46, UR, LUMBAR"
                  onChange={(e) => setSite(e.target.value)} />
              </Field>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3">
            {pack.evidenceGates.map((gate) => (
              <Field key={gate.kind} label={t(EVIDENCE_LABEL_KEYS[gate.kind])} htmlFor={`ev-${gate.kind}`}>
                <input
                  id={`ev-${gate.kind}`}
                  type="number"
                  min={0}
                  max={600}
                  placeholder="none on file"
                  className={inputClass}
                  value={state.evidenceAges[gate.kind] ?? ""}
                  onChange={(e) =>
                    studio.setEvidenceAge(gate.kind, e.target.value === "" ? null : Number(e.target.value))
                  }
                />
              </Field>
            ))}
          </div>

          {state.history.length > 0 && (
            <div className="mt-4">
              <p className="text-xs font-medium text-slate-600">{t("studio.history")}</p>
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {state.history.map((h, i) => (
                  <li key={`${h.code}-${h.site}-${i}`}
                    className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600">
                    <span className="font-mono font-semibold">{h.code}</span>
                    {h.site && <span>· {toothByNumber(h.site)?.label ?? h.site}</span>}
                    <span>· {h.monthsAgo} mo ago</span>
                    <button
                      type="button"
                      aria-label={`Remove history entry ${h.code} ${h.site}`}
                      onClick={() => studio.patch({ history: state.history.filter((x) => x !== h) })}
                      className="rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                    >
                      <XCircle className="h-3 w-3" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-4">
            <div className="flex items-end justify-between gap-2">
              <Field label={t("studio.notes")} htmlFor="p-notes" >
                <span className="text-[11px] font-normal text-slate-400">
                  {t("studio.notesNotice")}
                </span>
              </Field>
              {dictation.supported && (
                <button
                  type="button"
                  onClick={dictation.toggle}
                  aria-pressed={dictation.listening}
                  className={`mb-1 inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors ${
                    dictation.listening
                      ? "bg-rose-600 text-white hover:bg-rose-700"
                      : "border border-slate-300 bg-white text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <Mic className="h-3.5 w-3.5" aria-hidden />
                  {dictation.listening ? t("studio.stopDictation") : t("studio.dictate")}
                </button>
              )}
            </div>
            <textarea
              id="p-notes"
              rows={4}
              className={`mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm leading-6 text-slate-800 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none ${phiBlurred ? "blur-sm select-none" : ""}`}
              placeholder={t("studio.notesPlaceholder")}
              value={state.notes}
              onChange={(e) => studio.patch({ notes: e.target.value })}
            />
          </div>

          <div className="mt-4">
            <AttachmentUploader
              attachments={studio.attachments}
              onAdd={(att) => studio.setAttachments([...studio.attachments, att])}
              onRemove={(id) => studio.setAttachments(studio.attachments.filter((a) => a.id !== id))}
              defaultTooth={studio.state.site || "46"}
            />
          </div>
        </section>

        {/* RIGHT — Readiness, Privacy Shield, AI Copilot */}
        <div className="flex flex-col gap-4">
          <section aria-label="Pre-authorization readiness" className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="text-sm font-semibold text-slate-900">{t("readiness.title")}</h2>
            <div className="mt-3 flex items-center gap-4">
              <ScoreGauge score={evaluation.readinessScore} tone={meta.tone} />
              <div>
                <p className={`text-lg font-semibold ${STATUS_TEXT[evaluation.verdict === "ready" ? "pass" : evaluation.verdict === "no_preauth_needed" ? "info" : evaluation.verdict === "needs_attention" ? "warn" : "fail"]}`}>
                  {t(`verdict.${evaluation.verdict}` as MessageKey)}
                </p>
                <p className="mt-0.5 text-xs leading-5 text-slate-500">
                  {t(`verdict.${evaluation.verdict}.hint` as MessageKey)}
                </p>
                {evaluation.copay && (
                  <p className="mt-1.5 text-xs text-slate-600">
                    {t("readiness.copayTier")}{" "}
                    <span className="font-semibold">{evaluation.copay.copayPercent}%</span>{" "}
                    <span className="text-slate-400">({evaluation.copay.tierId})</span>
                  </p>
                )}
                {evaluation.preauthRequired.length > 0 && (
                  <p className="mt-1.5 text-xs text-slate-600">
                    {t("readiness.preauthRequired")}{" "}
                    <span className="font-mono font-semibold">{evaluation.preauthRequired.join(", ")}</span>
                  </p>
                )}
              </div>
            </div>

            {locale === "fr" && (
              <p className="mt-2 text-[11px] italic text-slate-400">{t("readiness.frNote")}</p>
            )}
            <ul className="mt-4 divide-y divide-slate-100 border-t border-slate-100 pt-1">
              {evaluation.items.map((item) => (
                <ChecklistItem
                  key={item.id}
                  item={item}
                  onFixGap={(kind) => studio.setEvidenceAge(kind, FRESH_AGE_MONTHS)}
                />
              ))}
              {evaluation.items.length === 0 && (
                <li className="py-3 text-sm text-slate-500">{t("readiness.noChecks")}</li>
              )}
            </ul>
          </section>

          <PrivacyShieldView rawText={rawText} scrubbed={scrubbed} onFirewallTest={testFirewall} phiBlurred={phiBlurred} />

          {/* Keyed on caseKey: switching demo cases, packs or New Case remounts
              the panel, clearing stale lint/narrative state cleanly. */}
          <CopilotPanel key={studio.caseKey} studio={studio} phiBlurred={phiBlurred} />
        </div>
      </div>
    </div>
  );
}

/**
 * AI Copilot panel. Owns its lint/narrative state so it can be remounted
 * (via caseKey) to reset outputs whenever the active case is replaced.
 */
function CopilotPanel({ studio, phiBlurred = false }: { studio: Studio; phiBlurred?: boolean }) {
  const { caseInput, scrubbed, pack, evaluation } = studio;
  const { t } = useI18n();
  const [lint, setLint] = useState<{ latencyMs: number; ok: boolean; error?: string } | null>(null);
  const [lintLoading, setLintLoading] = useState(false);
  const [narrativeAi, setNarrativeAi] = useState<{ provider: string; latencyMs: number; model?: string } | null>(null);
  const [narrativeText, setNarrativeText] = useState("");
  const [narrativeLoading, setNarrativeLoading] = useState(false);
  const [narrativeError, setNarrativeError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [savedBadge, setSavedBadge] = useState(false);

  const runLint = async () => {
    setLintLoading(true);
    try {
      const res = await post("/api/lint", { case: caseInput });
      const body = (await res.json().catch(() => null)) as { latencyMs?: number; message?: string; error?: string } | null;
      if (!res.ok) {
        setLint({ latencyMs: body?.latencyMs ?? 0, ok: false, error: body?.message ?? body?.error ?? `HTTP ${res.status}` });
      } else {
        setLint({ latencyMs: body?.latencyMs ?? 0, ok: true });
      }
    } catch {
      setLint({ latencyMs: 0, ok: false, error: "Network error — could not reach /api/lint." });
    } finally {
      setLintLoading(false);
    }
  };

  const runNarrative = async () => {
    setNarrativeLoading(true);
    setNarrativeError(null);
    try {
      const res = await post("/api/narrative", { case: caseInput, notes: scrubbed.text });
      const body = (await res.json().catch(() => null)) as {
        narrative?: string;
        ai?: { provider: string; latencyMs: number; model?: string };
        message?: string;
        error?: string;
      } | null;
      if (!res.ok || body?.narrative === undefined || !body?.ai) {
        setNarrativeError(
          body?.message ?? body?.error ?? `Request failed (HTTP ${res.status}).`,
        );
        return;
      }
      setNarrativeAi(body.ai);
      // Re-hydrate tokens locally — the vault never left the browser.
      setNarrativeText(restorePhi(body.narrative, scrubbed.vault));
    } catch {
      setNarrativeError("Network error — could not reach /api/narrative.");
    } finally {
      setNarrativeLoading(false);
    }
  };

  const copyNarrative = async () => {
    if (!narrativeText) return;
    try {
      await navigator.clipboard.writeText(narrativeText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable — user can select the text manually */
    }
  };

  /** PDF packet: PHI re-hydrated locally right before rendering — never sent. */
  const downloadPacket = () => {
    const doc = generateSubmissionPacketPdf({
      pack,
      patient: {
        name: studio.patient.name,
        dob: studio.patient.dob,
        memberId: studio.patient.memberId,
      },
      caseInput,
      evaluation,
      narrative: narrativeText,
      attachments: studio.attachments,
    });
    downloadPdf(doc, "preauthos-submission-packet.pdf");
  };

  /** Persists the de-identified case (tokenized notes, generated title). */
  const saveToTracker = async () => {
    const store = typeof window !== "undefined" ? window.localStorage : undefined;
    const adapter = new LocalBrowserStorageAdapter(store);
    // Ensure the demo starter pipeline exists before the first Studio save,
    // so saving from the Studio first still preserves the 4 demo cases.
    await ensurePipelineSeeded(adapter, store);
    const existing = await adapter.list();
    const now = new Date().toISOString();
    const initialStatus =
      evaluation.verdict === "ready" || evaluation.verdict === "no_preauth_needed" ? "ready" : "draft";
    await adapter.save({
      id: crypto.randomUUID(),
      title: deidentifiedTitle(caseInput, pack, 101 + existing.length),
      createdAt: now,
      updatedAt: now,
      input: caseInput,
      notes: scrubbed.text,
      status: initialStatus,
      statusHistory: [{ status: initialStatus, at: now }],
      estimatedValueCad: estimatedValueCadFor(caseInput),
      packId: pack.id,
    });
    setSavedBadge(true);
    setTimeout(() => setSavedBadge(false), 2500);
  };

  return (
    <>
      <section aria-label="AI copilot" className="rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-slate-900">{t("copilot.title")}</h2>
      <p className="mt-0.5 text-xs text-slate-500">{t("copilot.subtitle")}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={runLint}
          disabled={lintLoading}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-900 disabled:opacity-50"
        >
          {lintLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Server className="h-3.5 w-3.5" aria-hidden />}
          {t("copilot.lint")}
        </button>
        <button
          type="button"
          onClick={runNarrative}
          disabled={narrativeLoading}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-50"
        >
          {narrativeLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Sparkles className="h-3.5 w-3.5" aria-hidden />}
          {t("copilot.narrative")}
        </button>
        <button
          type="button"
          onClick={downloadPacket}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-900"
        >
          <FileDown className="h-3.5 w-3.5" aria-hidden />
          {t("copilot.packet")}
        </button>
        <button
          type="button"
          onClick={() => setInspectorOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-teal-500 hover:bg-teal-50"
        >
          <Radio className="h-3.5 w-3.5" aria-hidden />
          {t("copilot.inspect")}
        </button>
        <button
          type="button"
          onClick={() => void saveToTracker()}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
            savedBadge
              ? "bg-emerald-600 text-white"
              : "border border-slate-300 bg-white text-slate-700 hover:border-teal-500 hover:bg-teal-50"
          }`}
        >
          <Check className="h-3.5 w-3.5" aria-hidden />
          {savedBadge ? t("copilot.saved") : t("copilot.save")}
        </button>
        {lint && !lintLoading && (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
            {lint.ok ? `${lint.latencyMs}ms · /api/lint` : `Failed — ${lint.error ?? "error"}`}
          </span>
        )}
        {narrativeAi && !narrativeLoading && (
          <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-800">
            {latencyPill(narrativeAi)}
          </span>
        )}
      </div>

      {narrativeError && (
        <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {narrativeError}
        </p>
      )}

      {narrativeText && (
        <div className="mt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-600">{t("copilot.narrativeLabel")}</p>
            <button
              type="button"
              onClick={copyNarrative}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
            >
              {copied ? <Check className="h-3 w-3" aria-hidden /> : <Copy className="h-3 w-3" aria-hidden />}
              {copied ? t("common.copied") : t("copilot.copyNarrative")}
            </button>
          </div>
          <textarea
            rows={10}
            className={`mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm leading-6 text-slate-800 focus:border-teal-600 focus:outline-none ${phiBlurred ? "blur-sm select-none" : ""}`}
            value={narrativeText}
            onChange={(e) => setNarrativeText(e.target.value)}
          />
        </div>
      )}
      </section>

      <PayloadInspector
        open={inspectorOpen}
        onClose={() => setInspectorOpen(false)}
        pack={pack}
        caseInput={caseInput}
        evaluation={evaluation}
        tokenizedNotes={scrubbed.text}
        attachmentCount={studio.attachments.length}
      />
    </>
  );
}
