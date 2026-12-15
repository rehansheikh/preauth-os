# PreAuthOS — Analytics & Reporting Spec

Status: implemented in Sprint 7 · Scope: **Balanced ("Reporting")** · Placement: **Option A (5th-tab toggle)**

## Goals

Add a read-only Analytics & Reporting layer that serves two audiences without changing the 5-tab navigation:

1. **Single-clinic owners / office managers** — live metrics computed from the browser-local Pre-Auth Pipeline.
2. **Multi-clinic DSO executives** — the illustrative 15-clinic Canadian benchmark dataset (fictional).

## Non-negotiable constraints

- **Zero-PHI.** Analytics read only de-identified `StoredCase` fields; notes are never touched or exported. Rule-level detail is recomputed by re-running the deterministic engine on stored (already de-identified) case inputs.
- **Rule 8 separation.** Live local metrics and illustrative DSO benchmarks are never blended in one chart or one number. The 5th tab ("Analytics & DSO HQ") has a `My Clinic (Live)` / `DSO Network (Demo)` toggle; every chart takes exactly one data source and carries a provenance label. Live mode excludes the `pipeline-seed-*` demo starter cases by default (toggleable; an amber "Includes 4 synthetic pipeline seeds" pill appears whenever they are included). The empty state offers a 1-click "Preview with 4 demo pipeline cases" button when no user-saved cases exist.
- **Lightweight.** Pure SVG/CSS charts, zero chart libraries, offline-capable.
- **Useful exports.** A 1-page Zero-PHI Executive Summary PDF and an RFC-4180 de-identified CSV for both modes.

## Metrics (live, `src/lib/analytics/metrics.ts`)

| Metric | Definition |
| --- | --- |
| Outcome funnel + first-pass rate | Counts per status (draft/ready/submitted/approved/denied); first-pass rate = approved ÷ (approved + denied). |
| Live denial-driver Pareto | Denied cases contribute their recorded `denialCode`; open cases contribute every current engine failure: exclusions (N05), frequency violations (FREQ-CAP), and missing/stale required evidence (RAD-MISS, RAD-STALE, PERIO-MISS). Labels match the DSO network drivers. |
| Dollars at Risk vs Recovered (weekly) | Monday-anchored weekly buckets: at-risk = non-approved cases by `submittedAt`; recovered = approved cases by `decisionDate`. |
| Median cycle time | Median submitted→decision days: `statusHistory` timestamps first, falling back to `submittedAt` → `decisionDate`. Stage durations also derive from `statusHistory`. |
| Evidence-freshness compliance | % of open cases (draft/ready/submitted) with zero failing evidence checks. |
| Benchmark comparison strip | Side-by-side "My Clinic vs Illustrative Network" rows (first-pass rate, avg readiness, open deadlines) — two columns, two provenance chips, never blended. |

DSO network's denial-driver Pareto is **dynamic**: derived from the clinics matching the active Province/PMS filter (`dsoDenialDrivers(filteredClinics)`).

## Data model change

`StoredCaseSchema` gains a backward-compatible field (defaults to `[]`):

```ts
statusHistory: z.array(
  z.object({
    status: z.enum(["draft", "ready", "submitted", "approved", "denied"]),
    at: z.iso.datetime(),
  }),
).default([])
```

Entries are appended on creation (`saveToTracker`) and on every Pipeline Tracker transition.

## Exports

- **CSV (`src/lib/analytics/export.ts`)** — RFC-4180 quoting, no notes column, formula-injection neutralization (cells beginning with `=`, `+`, `-`, `@`, tab or CR are prefixed with `'`). Live: pipeline cases. Network: filtered clinics.
- **Executive PDF (`generateExecutiveReportPdf` in `src/lib/pdf-generator.ts`)** — 1 page: provenance header, KPI row, outcome funnel / comparison strip, top denial drivers, recommended actions, non-SaMD + illustrative footer. Generated entirely in the browser.

## File map

| File | Role |
| --- | --- |
| `src/lib/analytics/metrics.ts` | Pure live aggregations, benchmark comparison, recommended actions |
| `src/lib/analytics/export.ts` | CSV serializers + download helper |
| `src/components/charts/SvgCharts.tsx` | KPI card, donut, horizontal bars, trend line, empty state |
| `src/components/AnalyticsDashboard.tsx` | 5th-tab shell: mode toggle, live view, demo view |
| `src/components/DsoDashboard.tsx` | Network (demo) view — now with dynamic Pareto + exports |
| `src/lib/dso/network.ts` | Fictional dataset, filters, KPIs, dynamic denial drivers |
| `src/lib/pdf-generator.ts` | + `generateExecutiveReportPdf` |
| `src/lib/storage/adapter.ts` | + `statusHistory` |
| `src/components/PipelineTracker.tsx`, `ReadinessStudio.tsx` | Append `statusHistory` entries |
| `tests/analytics.test.ts` | Metrics, Pareto, cycle time, CSV safety, PDF smoke |

## UX wiring

- Tab label: **Analytics & DSO HQ** (id stays `dso`).
- Role pill drives the default mode: Dentist / Front Desk → `My Clinic (Live)`; DSO HQ → `DSO Network (Demo)`.
- 1-click **Download Executive Report PDF** and **Export CSV** buttons in both modes.
