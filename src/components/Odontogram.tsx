"use client";

import { useState } from "react";
import type { PolicyPack } from "@/rules/schema";
import { BODY_REGIONS } from "@/lib/ui/body-regions";
import { useI18n } from "@/lib/i18n/LocaleProvider";
import type { MessageKey } from "@/lib/i18n/messages";
import {
  FDI_TEETH,
  TOOTH_STATUS_LEGEND,
  toothStatus,
  type Tooth,
  type ToothStatus,
} from "@/lib/ui/odontogram";

type MarkMode = "select" | "crown" | "implant" | "missing";

const STATUS_STYLE: Record<ToothStatus, { fill: string; stroke: string; text: string; dash?: string }> = {
  selected: { fill: "#0f766e", stroke: "#115e59", text: "#ffffff" },
  "prior-crown": { fill: "#fde68a", stroke: "#d97706", text: "#78350f" },
  implant: { fill: "#fecdd3", stroke: "#e11d48", text: "#881337" },
  missing: { fill: "#f1f5f9", stroke: "#94a3b8", text: "#94a3b8", dash: "4 3" },
  healthy: { fill: "#ffffff", stroke: "#cbd5e1", text: "#334155" },
};

const SWATCH: Record<ToothStatus, string> = {
  selected: "bg-teal-700",
  "prior-crown": "bg-amber-300",
  implant: "bg-rose-200 border border-rose-600",
  missing: "bg-slate-100 border border-dashed border-slate-400",
  healthy: "bg-white border border-slate-300",
};

/** Tooth crown width by FDI position (1 incisor … 8 third molar). */
function toothWidth(position: number): number {
  if (position <= 3) return 20 + position * 2;
  if (position <= 5) return 26;
  if (position <= 7) return 32;
  return 28;
}

const TOOTH_H = 30;

/** Viewer-space coordinates for a tooth: two gentle arches, 16 teeth each. */
function toothCenter(tooth: Tooth): { x: number; y: number } {
  const rowIndex = tooth.displayOrder % 16; // 0..15 left→right within the arch
  const upper = tooth.displayOrder < 16;
  const x = 52 + (rowIndex * (720 - 104)) / 15;
  const curve = Math.sin((Math.PI * rowIndex) / 15);
  const y = upper ? 132 - 72 * curve : 208 + 72 * curve;
  return { x, y };
}

interface OdontogramProps {
  pack: PolicyPack;
  selectedSite: string;
  onSelectSite: (site: string) => void;
  crownHistory: { site: string; monthsAgo: number }[];
  implantSites: string[];
  missingTeeth: string[];
  onToggleCrown: (site: string) => void;
  onToggleImplant: (site: string) => void;
  onToggleMissing: (site: string) => void;
}

const LEGEND_KEYS: Record<ToothStatus, MessageKey> = {
  selected: "legend.selected",
  "prior-crown": "legend.priorCrown",
  implant: "legend.implant",
  missing: "legend.missing",
  healthy: "legend.healthy",
};

export function Odontogram({
  pack,
  selectedSite,
  onSelectSite,
  crownHistory,
  implantSites,
  missingTeeth,
  onToggleCrown,
  onToggleImplant,
  onToggleMissing,
}: OdontogramProps) {
  const [mode, setMode] = useState<MarkMode>("select");
  const { t } = useI18n();

  // HCAI rehab packs have no dentition: show the OCF-18 body region selector.
  if (pack.codeSystem === "HCAI") {
    return (
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
          {t("studio.regionHeading")}
        </p>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {BODY_REGIONS.map((r) => {
            const active = selectedSite === r.code;
            return (
              <button
                key={r.code}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectSite(r.code)}
                className={`rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                  active
                    ? "border-teal-700 bg-teal-700 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:border-teal-400 hover:bg-teal-50"
                }`}
              >
                {r.label}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const handleClick = (tooth: Tooth) => {
    onSelectSite(tooth.id);
    if (mode === "crown") onToggleCrown(tooth.id);
    if (mode === "implant") onToggleImplant(tooth.id);
    if (mode === "missing") onToggleMissing(tooth.id);
  };

  const inputs = { selectedSite, crownHistory, implantSites, missingTeeth };
  const modes: { id: MarkMode; labelKey: "studio.odoSelect" | "studio.odoCrown" | "studio.odoImplant" | "studio.odoMissing" }[] = [
    { id: "select", labelKey: "studio.odoSelect" },
    { id: "crown", labelKey: "studio.odoCrown" },
    { id: "implant", labelKey: "studio.odoImplant" },
    { id: "missing", labelKey: "studio.odoMissing" },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
          {t("studio.odoHeading")}
        </p>
        <div role="radiogroup" aria-label="Tooth marking mode" className="flex rounded-lg border border-slate-200 bg-white p-0.5">
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={mode === m.id}
              onClick={() => setMode(m.id)}
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                mode === m.id ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {t(m.labelKey)}
            </button>
          ))}
        </div>
      </div>

      <svg
        viewBox="0 0 720 340"
        role="group"
        aria-label="32-tooth Canadian FDI odontogram"
        className="mt-2 w-full select-none"
      >
        {FDI_TEETH.map((tooth) => {
          const status = toothStatus(tooth, inputs);
          const style = STATUS_STYLE[status];
          const { x, y } = toothCenter(tooth);
          const w = toothWidth(tooth.position);
          return (
            <g
              key={tooth.id}
              role="button"
              tabIndex={0}
              aria-label={tooth.label}
              aria-pressed={status === "selected"}
              onClick={() => handleClick(tooth)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  handleClick(tooth);
                }
              }}
              className="cursor-pointer outline-none focus-visible:opacity-80"
            >
              <title>{tooth.label}</title>
              <rect
                x={x - w / 2}
                y={y - TOOTH_H / 2}
                width={w}
                height={TOOTH_H}
                rx={7}
                fill={style.fill}
                stroke={style.stroke}
                strokeWidth={status === "selected" ? 2.5 : 1.5}
                strokeDasharray={style.dash}
              />
              <text
                x={x}
                y={y + 4}
                textAnchor="middle"
                fontSize="11"
                fontWeight={600}
                fill={style.text}
                pointerEvents="none"
              >
                {tooth.number}
              </text>
            </g>
          );
        })}
      </svg>

      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600" aria-label="Odontogram legend">
        {TOOTH_STATUS_LEGEND.map(({ status }) => (
          <li key={status} className="flex items-center gap-1.5">
            <span className={`inline-block h-3 w-3 rounded-sm ${SWATCH[status]}`} aria-hidden />
            {t(LEGEND_KEYS[status])}
          </li>
        ))}
      </ul>
    </div>
  );
}
