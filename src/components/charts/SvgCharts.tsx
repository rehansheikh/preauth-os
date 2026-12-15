"use client";

/**
 * Lightweight chart primitives — pure SVG/CSS, zero dependencies, crisp at
 * any scale, offline-capable. Every chart receives exactly ONE data source;
 * provenance labelling (live vs illustrative) is the caller's job.
 *
 * Accessibility: each SVG carries role="img" + aria-label and an internal
 * <title>; textual legends/values are real DOM text, not rasterized.
 */

// ---------------------------------------------------------------------------
// KPI card
// ---------------------------------------------------------------------------

export interface KpiCardProps {
  label: string;
  value: string;
  sub?: string;
  tone?: string;
}

export function KpiCard({ label, value, sub, tone = "text-slate-900" }: KpiCardProps) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
      <p className="text-[11px] font-medium text-slate-500">{label}</p>
      <p className={`mt-1 text-lg font-bold ${tone}`}>{value}</p>
      {sub !== undefined && <p className="mt-0.5 text-[11px] text-slate-400">{sub}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Donut chart (outcome funnel)
// ---------------------------------------------------------------------------

export interface DonutSegment {
  label: string;
  value: number;
  color: string;
}

export function DonutChart({
  segments,
  centerValue,
  centerLabel,
  size = 150,
}: {
  segments: DonutSegment[];
  centerValue: string;
  centerLabel: string;
  size?: number;
}) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const ariaLabel = `${centerLabel}: ${centerValue}. ${segments.map((s) => `${s.label}: ${s.value}`).join(", ")}`;
  return (
    <div className="flex flex-wrap items-center gap-4">
      <svg viewBox="0 0 140 140" style={{ width: size, height: size }} role="img" aria-label={ariaLabel} className="shrink-0">
        <title>{ariaLabel}</title>
        <circle cx="70" cy="70" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="16" />
        {total > 0 &&
          segments
            .filter((s) => s.value > 0)
            .map((s) => {
              const length = (s.value / total) * circumference;
              const dash = `${length} ${circumference - length}`;
              const el = (
                <circle
                  key={s.label}
                  cx="70"
                  cy="70"
                  r={radius}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="16"
                  strokeDasharray={dash}
                  strokeDashoffset={-offset}
                  transform="rotate(-90 70 70)"
                />
              );
              offset += length;
              return el;
            })}
        <text x="70" y="66" textAnchor="middle" fontSize="24" fontWeight="700" fill="#0f172a">
          {centerValue}
        </text>
        <text x="70" y="84" textAnchor="middle" fontSize="8" fill="#64748b">
          {centerLabel}
        </text>
      </svg>
      <ul className="flex min-w-[140px] flex-col gap-1.5 text-xs">
        {segments.map((s) => (
          <li key={s.label} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5 text-slate-600">
              <span className="inline-block h-3 w-3 rounded-sm" style={{ backgroundColor: s.color }} aria-hidden />
              {s.label}
            </span>
            <span className="font-semibold text-slate-800">{s.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Horizontal Pareto bars (denial drivers)
// ---------------------------------------------------------------------------

export interface BarItem {
  label: string;
  value: number;
  display?: string;
}

export function HBarChart({
  items,
  tone = "bg-teal-600",
  emptyText = "No data yet.",
}: {
  items: BarItem[];
  tone?: string;
  emptyText?: string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  if (items.length === 0) {
    return <p className="text-sm text-slate-500">{emptyText}</p>;
  }
  return (
    <ul className="flex flex-col gap-2.5" aria-label="Horizontal bar chart">
      {items.map((i) => (
        <li key={i.label}>
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-slate-700">{i.label}</span>
            <span className="font-semibold text-slate-500">{i.display ?? i.value}</span>
          </div>
          <div
            className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100"
            role="img"
            aria-label={`${i.label}: ${i.display ?? i.value}`}
          >
            <div className={`h-full rounded-full ${tone}`} style={{ width: `${(i.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Two-series trend line (dollars at risk vs recovered)
// ---------------------------------------------------------------------------

export interface TrendSeries {
  label: string;
  color: string;
  values: number[];
}

export function TrendChart({
  labels,
  series,
  formatValue,
  emptyText = "Not enough local history yet — weekly buckets appear once cases span at least two weeks.",
  latestLabel = "(latest)",
}: {
  labels: string[];
  series: TrendSeries[];
  formatValue: (n: number) => string;
  /** Localized insufficient-history message (defaults to English). */
  emptyText?: string;
  /** Localized "(latest)" legend suffix. */
  latestLabel?: string;
}) {
  if (labels.length < 2) {
    return <p className="text-sm text-slate-500">{emptyText}</p>;
  }
  const width = 560;
  const height = 150;
  // left padding fits right-aligned CAD labels like "$1,890.00" without clipping at x = 0
  const pad = { top: 14, right: 12, bottom: 22, left: 64 };
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const x = (i: number) => pad.left + (i / (labels.length - 1)) * (width - pad.left - pad.right);
  const y = (v: number) => height - pad.bottom - (v / max) * (height - pad.top - pad.bottom);
  const ariaLabel = `Weekly trend. ${series
    .map((s) => `${s.label}: ${formatValue(s.values.at(-1) ?? 0)} latest, peak ${formatValue(Math.max(...s.values))}`)
    .join("; ")}`;
  return (
    <div className="flex flex-col gap-2">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={ariaLabel} className="w-full">
        <title>{ariaLabel}</title>
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={width - pad.right} y1={y(max * t)} y2={y(max * t)} stroke="#e2e8f0" strokeWidth="1" />
            <text x={pad.left - 6} y={y(max * t) + 3} textAnchor="end" fontSize="8" fill="#94a3b8">
              {formatValue(Math.round(max * t))}
            </text>
          </g>
        ))}
        {series.map((s) => (
          <g key={s.label}>
            <polyline
              points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")}
              fill="none"
              stroke={s.color}
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            {s.values.map((v, i) => (
              <circle key={i} cx={x(i)} cy={y(v)} r="3" fill={s.color} />
            ))}
          </g>
        ))}
        <text x={pad.left} y={height - 6} fontSize="8" fill="#94a3b8">
          {labels[0]}
        </text>
        <text x={width - pad.right} y={height - 6} textAnchor="end" fontSize="8" fill="#94a3b8">
          {labels[labels.length - 1]}
        </text>
      </svg>
      <ul className="flex flex-wrap gap-4 text-[11px]">
        {series.map((s) => (
          <li key={s.label} className="flex items-center gap-1.5 text-slate-600">
            <span className="inline-block h-3 w-3 rounded-sm" style={{ backgroundColor: s.color }} aria-hidden />
            {s.label}: <span className="font-semibold">{formatValue(s.values.at(-1) ?? 0)}</span> {latestLabel}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Insufficient-data / empty state
// ---------------------------------------------------------------------------

export function InsufficientData({
  what,
  action,
  text,
}: {
  what: string;
  /** Fully localized empty-state message; when omitted, English default with `what`. */
  text?: string;
  /** Optional 1-click action rendered inside the empty state. */
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-5 text-center">
      <p className="text-sm text-slate-500">
        {text ?? <>
          No {what} yet in this browser&apos;s local pipeline. Save and track cases in the Readiness Studio and
          Pipeline Tracker to build live history.
        </>}
      </p>
      {action}
    </div>
  );
}
