"use client";

import type { ReactNode } from "react";
import { Building2, Calculator, ClipboardList, FileX2, ShieldCheck, Stethoscope } from "lucide-react";
import { APP_NAME } from "@/lib/constants";
import type { StudioRole } from "@/lib/ui/use-studio";

export const TABS = [
  { id: "studio", label: "Readiness Studio", icon: Stethoscope, sprint: null },
  { id: "copay", label: "Co-Pay Estimator", icon: Calculator, sprint: null },
  { id: "appeals", label: "Denial Appeals", icon: FileX2, sprint: null },
  { id: "tracker", label: "Pre-Auth Tracker", icon: ClipboardList, sprint: 6 },
  { id: "dso", label: "DSO HQ", icon: Building2, sprint: 6 },
] as const;

export type TabId = (typeof TABS)[number]["id"];

const ROLES: { id: StudioRole; label: string }[] = [
  { id: "dentist", label: "Dentist" },
  { id: "front-desk", label: "Front Desk" },
  { id: "dso-hq", label: "DSO HQ" },
];

interface AppShellProps {
  packId: string;
  packOptions: { id: string; name: string; version: string; codeSystem: string }[];
  onPackChange: (packId: string) => void;
  role: StudioRole;
  onRoleChange: (role: StudioRole) => void;
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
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
  children,
}: AppShellProps) {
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
                <p className="hidden text-xs leading-tight text-slate-500 sm:block">
                  Privacy-first pre-authorization · Zero-PHI
                </p>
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
                className="h-9 max-w-[240px] truncate rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-800 focus:border-teal-600 focus:outline-none"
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
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <nav aria-label="Sections" className="-mx-1 overflow-x-auto">
            <ul className="flex min-w-max items-center gap-1 px-1">
              {TABS.map(({ id, label, icon: Icon, sprint }) => {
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
                      {label}
                      {sprint !== null && (
                        <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-normal text-slate-500">
                          Sprint {sprint}
                        </span>
                      )}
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

export function TabPlaceholder({ tab }: { tab: (typeof TABS)[number] }) {
  const Icon = tab.icon;
  return (
    <section className="mx-auto mt-16 max-w-md rounded-2xl border border-slate-200 bg-white p-10 text-center">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
        <Icon className="h-6 w-6" aria-hidden />
      </span>
      <h1 className="mt-4 text-lg font-semibold text-slate-900">{tab.label}</h1>
      <p className="mt-2 text-sm text-slate-500">
        Coming in Sprint {tab.sprint}. The rule engine and API routes are live today — try the Readiness Studio.
      </p>
    </section>
  );
}
