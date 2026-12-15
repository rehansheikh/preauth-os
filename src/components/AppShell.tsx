"use client";

import type { ReactNode } from "react";
import {
  Building2,
  Calculator,
  ClipboardList,
  Eye,
  EyeOff,
  FileX2,
  ShieldCheck,
  Stethoscope,
} from "lucide-react";
import { APP_NAME } from "@/lib/constants";
import { useI18n } from "@/lib/i18n/LocaleProvider";
import type { Locale, MessageKey } from "@/lib/i18n/messages";
import type { StudioRole } from "@/lib/ui/use-studio";

export const TABS = [
  { id: "studio", labelKey: "tab.studio", icon: Stethoscope },
  { id: "copay", labelKey: "tab.copay", icon: Calculator },
  { id: "appeals", labelKey: "tab.appeals", icon: FileX2 },
  { id: "tracker", labelKey: "tab.tracker", icon: ClipboardList },
  { id: "dso", labelKey: "tab.dso", icon: Building2 },
] as const satisfies readonly { id: string; labelKey: MessageKey; icon: unknown }[];

export type TabId = (typeof TABS)[number]["id"];

const ROLES: { id: StudioRole; labelKey: MessageKey }[] = [
  { id: "dentist", labelKey: "role.dentist" },
  { id: "front-desk", labelKey: "role.frontDesk" },
  { id: "dso-hq", labelKey: "role.dso" },
];

const LOCALES: Locale[] = ["en", "fr"];

interface AppShellProps {
  packId: string;
  packOptions: { id: string; name: string; version: string; codeSystem: string }[];
  onPackChange: (packId: string) => void;
  role: StudioRole;
  onRoleChange: (role: StudioRole) => void;
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  /** Front-desk privacy screen: blurs local patient identifiers in the Studio. */
  phiBlurred: boolean;
  onTogglePhiBlur: () => void;
  children: ReactNode;
}

export function AppShell({
  packId,
  packOptions,
  onPackChange,
  role,
  onRoleChange,
  activeTab,
  onTabChange,
  phiBlurred,
  onTogglePhiBlur,
  children,
}: AppShellProps) {
  const { t, locale, setLocale } = useI18n();

  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white">
                <ShieldCheck className="h-5 w-5" aria-hidden />
              </span>
              <div>
                <p className="text-sm font-semibold leading-tight text-slate-900">{APP_NAME}</p>
                <p className="hidden text-xs leading-tight text-slate-500 sm:block">{t("shell.tagline")}</p>
              </div>
            </div>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor="pack-switcher">
                Policy pack
              </label>
              <select
                id="pack-switcher"
                value={packId}
                onChange={(e) => onPackChange(e.target.value)}
                className="h-9 max-w-[220px] truncate rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-800 focus:border-teal-600 focus:outline-none"
              >
                {packOptions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.codeSystem})
                  </option>
                ))}
              </select>

              <div
                role="radiogroup"
                aria-label="Demo role"
                className="flex h-9 items-center rounded-lg border border-slate-300 bg-white p-0.5"
              >
                {ROLES.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    role="radio"
                    aria-checked={role === r.id}
                    onClick={() => onRoleChange(r.id)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      role === r.id ? "bg-teal-700 text-white" : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {t(r.labelKey)}
                  </button>
                ))}
              </div>

              {/* EN | FR language toggle */}
              <div
                role="radiogroup"
                aria-label={t("shell.language")}
                className="flex h-9 items-center rounded-lg border border-slate-300 bg-white p-0.5"
              >
                {LOCALES.map((l) => (
                  <button
                    key={l}
                    type="button"
                    role="radio"
                    aria-checked={locale === l}
                    aria-label={l === "en" ? "English" : "Français"}
                    onClick={() => setLocale(l)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold uppercase transition-colors ${
                      locale === l ? "bg-slate-800 text-white" : "text-slate-500 hover:bg-slate-100"
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>

              {/* Front-desk privacy screen toggle (also Ctrl/Cmd+Shift+L) */}
              <button
                type="button"
                onClick={onTogglePhiBlur}
                aria-pressed={phiBlurred}
                title={t("shell.blurHint")}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                  phiBlurred
                    ? "border-amber-400 bg-amber-100 text-amber-900 hover:bg-amber-200"
                    : "border-slate-300 bg-white text-slate-600 hover:border-teal-500 hover:bg-teal-50"
                }`}
              >
                {phiBlurred ? <EyeOff className="h-3.5 w-3.5" aria-hidden /> : <Eye className="h-3.5 w-3.5" aria-hidden />}
                <span className="hidden sm:inline">{t("shell.blurPhi")}</span>
                <kbd className="hidden rounded border border-slate-300 bg-slate-50 px-1 font-mono text-[10px] font-normal text-slate-500 lg:inline">
                  Ctrl+Shift+L
                </kbd>
              </button>
            </div>
          </div>

          <nav aria-label="Sections" className="-mx-1 overflow-x-auto">
            <ul className="flex min-w-max items-center gap-1 px-1">
              {TABS.map(({ id, labelKey, icon: Icon }) => {
                const active = id === activeTab;
                return (
                  <li key={id}>
                    <button
                      type="button"
                      aria-current={active ? "page" : undefined}
                      onClick={() => onTabChange(id)}
                      className={`flex items-center gap-1.5 rounded-t-lg border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
                        active
                          ? "border-teal-700 text-teal-800"
                          : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden />
                      {t(labelKey)}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">{children}</main>
    </div>
  );
}
