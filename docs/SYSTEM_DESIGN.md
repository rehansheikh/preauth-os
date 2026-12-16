# PreAuthOS — System Design Document

| | |
| --- | --- |
| **Project** | PreAuthOS — Privacy-First, Rule-Backed AI Pre-Authorization Engine for Healthcare |
| **Repository** | `github.com/rehansheikh/preauth-os` |
| **Status** | Hackathon build (Nexus), Sprint 1–8 merged on `main` |
| **Stack** | Next.js 16 (App Router) · TypeScript (strict) · Zod 4 · Vitest 5 · Tailwind CSS 4 · jsPDF 4 · Lucide |
| **Docs** | `docs/ANALYTICS_SPEC.md` (analytics deep-dive) · `CLAUDE.md` (conventions) · `NEXUS_LOG.md` (build log) |

---

## 1. Purpose & Non-Goals

### 1.1 The problem

In Canadian dental pre-authorization (launching payer: the Canadian Dental Care Plan, CDCP 2026), most first-pass denials are **documentation failures** — a stale radiograph, a missing 6-point periodontal chart, a frequency cap that was never checked — not coverage disputes. Each denial triggers a reconsideration loop measured in weeks, during which patients cancel treatment and production is lost.

### 1.2 What PreAuthOS does

PreAuthOS moves the payer's rules to the moment of booking. Given a case (de-identified by construction), a **deterministic rule engine** produces a 0–100 readiness score with pass / warn / fail items, each citing the exact policy clause. Around that core it provides: an interactive clinical input UI, a Zero-PHI privacy pipeline, an AI copilot for narratives and appeals, client-side PDF generation, a co-pay estimator, a pipeline tracker, analytics, and a sandbox payer gateway that serializes cases into real wire formats (CDAnet v4, X12 278, HCAI OCF-18).

### 1.3 Non-goals & regulatory framing

- PreAuthOS is **not a medical device (non-SaMD)**. It is an administrative documentation aid; it does not diagnose, treat, or advise. The disclaimer is rendered in the UI footer and every PDF (`src/lib/constants.ts`).
- All policy pack values are **illustrative encodings** for demonstration; they must be verified against payer documentation.
- The payer gateway is a **simulator**. It never contacts an insurer; every payload and acknowledgement is marked `simulated: true`.
- The 15-clinic DSO dataset is **fictional**; all demo cases are synthetic.

### 1.4 Design constraints (invariant across the system)

1. **Zero-PHI out of the browser.** Identifiers are tokenized client-side; the server rejects raw PHI with HTTP 422.
2. **Rule 8 separation.** Live local metrics and illustrative benchmark data are never blended in one number or chart.
3. **Determinism where it matters.** Rule evaluation, wire serialization, sandbox adjudication and reference IDs are pure functions — same input, same output, auditable.
4. **Zero bloat.** No chart libraries (pure SVG/CSS), no i18n framework (typed catalog), no state library (React hooks + pure modules).
5. **Graceful degradation.** No AI key → deterministic templates. No Web Speech → dictation button hidden. No localStorage → read-only empty states.

---

## 2. System Context

```mermaid
flowchart LR
  subgraph Browser["Clinic browser (trusted for PHI)"]
    UI[Readiness Studio\n5 tabs]
    Scrub[PHI scrubber\n+ token vault]
    Engine[Rules engine\n(client-side copy)]
    PDF[PDF generator]
    Store[(localStorage\npipeline + locale)]
  end
  subgraph Server["Next.js API routes (untrusted payload zone)"]
    Guard[guardedPost pipeline]
    AI[AI client\nFireworks / fallback]
  end
  Packs[(Policy Packs\n4 JSON)]:::data
  Sandbox[Payer gateway sandbox\nCDAnet v4 / X12 278 / OCF-18]:::data
  UI -->|scrubbed payload| Guard
  Guard --> AI
  Engine -.reads.- Packs
  UI -.reads.- Engine
  AI -.simulates.- Sandbox
  classDef data fill:#eef,stroke:#99c;
```

**Trust boundaries.** PHI exists only inside the browser (clinic-controlled). Everything crossing the network is tokenized and schema-validated. The server treats every payload as untrusted: it re-checks for PHI *before* validation, never logs bodies, and rate-limits per IP.

---

## 3. Architecture Overview

Three layers, deliberately thin:

1. **Browser layer** (client components + pure modules) — owns PHI, the rule engine, charts, PDFs, storage and i18n. The engine also runs client-side so readiness updates live as the user types.
2. **API layer** (4 Next.js route handlers) — `GET /api/policies`, `POST /api/lint`, `POST /api/narrative`, `POST /api/appeal`. All POSTs flow through one hardened guard pipeline. The AI client is the only server-side consumer of external services (Fireworks).
3. **Domain layer** (pure, no React, no I/O) — `src/rules/*` (schema, engine, packs), `src/lib/payer/gateway.ts` (serializers + sandbox), `src/lib/analytics/*`, `src/lib/copay-calculator.ts`, `src/lib/tracker/pipeline.ts`. ~90% of the logic lives here and is unit-tested without a browser or server.

### 3.1 Request lifecycle (POST /api/narrative, representative)

```mermaid
sequenceDiagram
  participant B as Browser (scrubbed payload)
  participant G as guardedPost pipeline
  participant Z as Zod schema
  participant F as PHI firewall
  participant A as AI client
  B->>G: JSON { case, notes:[tokens] }
  G->>G: rate limit (per-IP sliding window) → 429
  G->>G: content-type + 64 KB body cap → 415/413
  G->>F: containsRawPhi(all string fields)
  F-->>G: raw PHI found → 422 (types only, never values)
  G->>Z: safeParse → 400 (paths only, never values)
  Z-->>G: typed input
  G->>A: generate({system, context, clinicalNotes})
  A->>A: Fireworks call (max_tokens ≤ 900, XML delimiters)
  A-->>A: on error/timeout → deterministic template
  A-->>G: text + provider + latency
  G-->>B: { narrative, ai, evaluation, latencyMs }
```

---

## 4. Module Map

```
src/
├── app/
│   ├── layout.tsx              Root layout: LocaleProvider, RegulatoryFooter, PWA manifest
│   ├── page.tsx                Client shell: tab state, PHI-blur hotkey, role→tab routing
│   └── api/                    4 route handlers (thin; logic in lib/)
│       ├── policies/           GET — pack registry summaries
│       ├── lint/               POST — deterministic evaluation
│       ├── narrative/          POST — AI pre-auth narrative
│       └── appeal/             POST — reconsideration letter + deadline
├── rules/                      DOMAIN (pure)
│   ├── schema.ts               PolicyPack, CaseInput, EvaluationItem Zod schemas
│   ├── engine.ts               evaluateCase + deadline/date math
│   └── packs/                  4 JSON packs + validated registry (index.ts)
├── lib/
│   ├── phi-scrubber.ts         Client detector/tokenizer + containsRawPhi firewall
│   ├── api/guard.ts            guardedPost pipeline (shared hardening)
│   ├── api/schemas.ts          Request Zod schemas
│   ├── security/rate-limit.ts  Sliding-window limiter + clientIp precedence
│   ├── ai/client.ts            AIClient: Fireworks adapter + deterministic fallback
│   ├── ai/templates.ts         Trusted system prompts + fallback texts
│   ├── payer/gateway.ts        Wire serializers + SandboxPayerGateway
│   ├── copay-calculator.ts     Fee guide, estimate math, CSV import
│   ├── tracker/pipeline.ts     Stored-case domain logic, seeds, seeding flag
│   ├── analytics/metrics.ts    Pure live aggregations + benchmark comparison
│   ├── analytics/export.ts     RFC-4180 CSV + formula-injection neutralization
│   ├── dso/network.ts          Fictional 15-clinic dataset, filters, dynamic Pareto
│   ├── image-sanitizer.ts      Magic-byte validation, canvas re-encode, sample X-ray
│   ├── pdf-generator.ts        4 PDFs (packet, consent EN/FR, appeal, executive)
│   ├── storage/adapter.ts      StoredCase schema + LocalBrowserStorageAdapter
│   ├── i18n/messages.ts        Typed 289-key EN/FR catalog + t() + fmt()
│   ├── i18n/LocaleProvider.tsx Locale store (useSyncExternalStore, SSR-safe)
│   ├── constants.ts            Disclaimers, size caps
│   ├── seed-cases.ts           3 fictional demo cases
│   └── ui/                     Presentation-domain helpers (case-input, odontogram
│                               model, fix-gap, appeal-utils, highlight, use-studio,
│                               use-dictation, patient-block, body-regions, format)
└── components/                 14 client components + charts/SvgCharts.tsx
```

---

## 5. Data Model

### 5.1 PolicyPack (`src/rules/schema.ts`, Zod-validated at load)

```ts
PolicyPack {
  id, name, version, effectiveDate, status, illustrative: true
  payer { name, program, type: public|private|auto_insurance, country, region?, submissionForm? }
  codeSystem: CDA | CDT | HCAI
  source { title, url?, note }            // provenance + illustrative warning
  appeal { windowDays, citation }         // e.g. CDCP 60 days
  approval { validityMonths, citation }   // e.g. 12 months
  evidenceGates[]  { kind, maxAgeMonths, citation }   // radiograph <12mo, perio <12mo…
  copayTiers[]    { id, label, copayPercent, incomeMin?, incomeMax?, citation }
  procedures[]    { code, description, category, unitValue?, requiresSite?,
                    preauth: always|never|units_exceed{threshold, windowMonths, codes,
                                                       appliesFromAge?, ageTiers[]},
                    requiredEvidence[], frequencyCaps[]{scope: patient|site, max,
                                                       windowMonths, codes?, citation},
                    prerequisites[] (existing_restoration_min_age, min_patient_age) }
  exclusions[]    { id (e.g. N05), label, codes[], citation }
}
```

Load-time refinements (a malformed pack fails the build, not the clinic): duplicate procedure codes; required evidence without a matching gate; a code that is both covered and excluded. Four packs ship: `cdcp-2026` (primary), `sunlife-private`, `us-delta-dental`, `ontario-hcai-rehab`.

### 5.2 CaseInput (de-identified by construction)

Ages and relative months only — never names, IDs or calendar dates:

```ts
CaseInput {
  packId, patientAge, copayTierId?
  procedures[]  { code, site?, quantity }        // site = FDI tooth / quadrant / region code
  evidence[]    { kind, ageMonths, site? }
  history[]     { code, site?, monthsAgo, quantity }
  existingRestorations[] { site, ageMonths }
}
```

### 5.3 StoredCase (browser localStorage, Zero-PHI)

```ts
StoredCase {
  id, title (generated, de-identified), createdAt, updatedAt
  input: CaseInput
  notes (tokenized only — never raw PHI)
  status: draft|ready|submitted|approved|denied
  statusHistory[] { status, at: ISO-datetime }   // cycle-time analytics
  estimatedValueCad, submittedAt?, decisionDate?, denialCode?, payerRef?, packId?
}
```

Backward compatible: every tracking field is optional with a default, so records written by earlier sprints parse unchanged. A `preauthos:pipeline:init` flag (`seeded | cleared`) in the same store makes demo seeding exactly-once and honors "Clear All Local Data".

### 5.4 Wire payloads (`src/lib/payer/gateway.ts`)

Three Zod-validated JSON shapes, each with a fixed-field segment preview:

| Format | Route | Key fields |
| --- | --- | --- |
| **CDAnet v4** | `cdcp-2026`, `sunlife-private` | Version `04`, Transaction `03` (predetermination) / `23` (EOB ack), Plan `3333333` (CDCP) / `7777777`, 5-digit CDA codes, FDI tooth, surface/arch, attachment count |
| **X12 278** | `us-delta-dental` | `ST*278`, 9-digit control number (stable hash), CDT service lines `SV1*HC:Dxxxx`, subscriber tokens |
| **OCF-18** | `ontario-hcai-rehab` | Form type, insurer, goods & services with units and body region |

All patient/provider fields are placeholder tokens (`[PATIENT_NAME]`, `[PROVIDER_ID]`, …); notes travel tokenized. `zeroPhi: true` is asserted and contract-tested.

---

## 6. Rules Engine

`evaluateCase(pack, caseInput)` — pure, no clock/randomness/IO.

**Pipeline per procedure line:**

1. **Exclusion check** — hard exclusions short-circuit: `fail`, score capped at 0, alert raised (e.g. N05 implant crown).
2. **Unknown code** — `warn` (cannot be evaluated against this pack).
3. **Pre-auth trigger** — `always` / `never` / `units_exceed` (history + request units over the window, with optional `ageTiers` overriding the threshold per band, e.g. pediatric scaling 0–11: 0.5 units, 12–16: 1, 17+: 4).
4. **Site required** — `fail` when a site-requiring procedure has none.
5. **Frequency caps** — patient- and site-scoped windows; the overflowing line is attributed so multi-line requests point at the right service.
6. **Prerequisites** — e.g. core build-up requires an existing restoration > 24 months on the site.
7. **Evidence gates** — freshest evidence per required kind must be strictly within `maxAgeMonths` (missing and stale are distinct failures). Items carry a structured `evidenceKind` so the UI's Fix Gap targets the exact check.

**Scoring:** pass = 1, warn = 0.5, info unscored; any fail caps the score at 59; any exclusion → 0. Verdict: `blocked` (exclusion/frequency fail) → `needs_attention` → `ready` / `no_preauth_needed`.

**Deadline math:** `appealDeadline` (windowDays), `approvalExpiry` (validityMonths, month-end clamped), UTC-safe with strict ISO validation.

---

## 7. Security & Privacy Architecture

### 7.1 Threat model (PHI-centric)

| Threat | Control |
| --- | --- |
| PHI sent to server / LLM | Client scrubber tokenizes identifiers before any fetch; server firewall rejects raw PHI (422) **before** Zod validation so rejected text is never echoed in error messages |
| PHI persisted | localStorage stores only de-identified titles + tokenized notes; analytics never read notes; CSV export has no notes column |
| PHI on shared monitors | Front-desk privacy blur (`Ctrl/Cmd+Shift+L`) blurs identifier fields and the Local Clinic View |
| Malicious "image" uploads | Allowlist `image/jpeg`/`image/png` by MIME **and** magic bytes (`FF D8 FF` / `89 50 4E 47`), 5 MB cap, canvas re-encode strips EXIF/embedded payloads |
| Prompt injection via notes or payer denial text | Untrusted text wrapped in `<clinical_notes>` / `<denial_reason>` XML blocks, `<`/`>` neutralized (`sanitizeForDelimiters`); system prompts instruct data-only treatment; trusted rule context kept separate |
| Spreadsheet formula injection | CSV cells beginning with `= + - @` (tab, CR) are apostrophe-prefixed; RFC-4180 quoting |
| Abuse / scraping | Per-IP sliding-window rate limit (default 30/min) with `Retry-After`; 64 KB body cap; content-type check |
| Traffic-layer attacks | CSP, HSTS, `X-Frame-Options: DENY`, `nosniff`, `no-referrer`, Permissions-Policy (`microphone=(self)` for dictation); `no-store` on API responses |
| Sensitive logs | Metadata only: route, status, latency, error class. Bodies are never logged — tested by inspection of `guardedPost` |

### 7.2 Scrubber design (`src/lib/phi-scrubber.ts`)

Pattern-based detectors (email, labeled DOB, 11-digit CDCP ID incl. grouped, NA phone, Canadian postal, labeled/honorific patient names) run with priority resolution for overlaps; known names expand to all inline mentions (so "Mrs. Avery" is caught later in prose). Findings map to reversible tokens — first value `[TYPE]`, later distinct values `[TYPE_2]`, repeated values share a token — with the vault kept client-side. `containsRawPhi()` reuses the same detectors as the server firewall, so detection can't drift between sides. Appeal submissions scrub notes + denial reason as **one combined payload** (sentinel-split), making token-index collisions structurally impossible.

**Honest limitation (documented):** pattern detection is a best-effort safety net, not a guarantee of de-identification; the UI says so and users review text before submitting.

### 7.3 Rule 8 separation

The Analytics tab has a single data-source toggle — `My Clinic (Live)` (browser-local records, `pipeline-seed-*` demo cases excluded by default with a badged toggle) vs `DSO Network (Demo)` (fictional dataset). Every chart receives exactly one source; comparisons are strictly side-by-side columns with provenance chips.

---

## 8. AI Layer

`AIClient` interface with two implementations:

- **FireworksAIClient** — OpenAI-compatible chat completions, server-side only (`server-only` import guard). Strict `max_tokens` cap (≤ 900), 20 s timeout, measured latency, temperature 0.2. User-derived text is never trusted: system prompts are authored server-side, rule output goes into `<policy_context>`, notes into `<clinical_notes>`.
- **DeterministicAIClient** — zero-key fallback rendering rule-derived templates (narrative, appeal letter). Used automatically when `FIREWORKS_API_KEY` is absent or the upstream call fails/times out, so the product never hard-depends on an LLM. The UI shows which path served the request via a latency pill ("240ms · Fireworks" / "12ms · Deterministic Fallback").

---

## 9. Payer Gateway (Sandbox)

`PayerGatewayAdapter { buildWirePayload, submitPredetermination, checkStatus }`.

- **Serializers** are pure and deterministic (same case → byte-identical preview; X12 control numbers derive from a stable FNV-1a hash).
- **Sandbox adjudication** derives purely from the rule evaluation: `blocked → rejected` (carries the exclusion code, e.g. N05), `score === 100 → approved` (with pack-specific validity date), otherwise `pending_review`. Reference IDs are hash-derived and stable.
- **Disclosure:** `simulated: true` on every payload/ack; amber banner in the inspector; "NOT A LIVE TRANSMISSION" in every segment preview; the sandbox is explicitly a simulator for real-clearinghouse adapters later.
- The Payload Inspector modal shows the exact wire JSON + segment preview for the active case and a one-click round-trip. Acks are keyed by payload hash + readiness score + verdict, so editing the case (or Fix Gap) invalidates a stale acknowledgement.

---

## 10. Frontend Architecture

- **App shell:** sticky header (brand, live 4-pack switcher, role pills Dentist / Front Desk / DSO HQ, `EN | FR` toggle, Blur-PHI button), 5 tabs, persistent regulatory footer.
- **State:** one `useStudio()` hook (React state + memoized derived case input / evaluation / scrub result / `caseKey`). All state↔engine mapping lives in the pure `src/lib/ui/case-input.ts`, unit-testable without React. `caseKey` increments on any case replacement; derived panels (Copilot, AppealBuilder, Analytics mode) are **keyed on it**, so remounting replaces the forbidden setState-in-effect pattern (which the React-compiler lint rules reject).
- **Readiness Studio:** clinical input (identifier card badged Browser-Local Only, pack-driven procedure & evidence-age inputs, linked procedure chips, notes + Web Speech dictation via `useSyncExternalStore` feature detection), odontogram (32 FDI teeth; HCAI packs swap it for an OCF-18 body-region grid), readiness gauge + cited checklist with Fix Gap, Privacy Shield (split PHI vs tokenized view + live 422 firewall demo), AI copilot.
- **i18n:** typed 289-key catalog; `fr` is `Record<MessageKey, string>`, so parity is a **compile error** if broken. Locale lives in a tiny external store consumed through `useSyncExternalStore` (server snapshot `"en"` → zero hydration mismatches), persisted at `preauthos:locale`, cross-tab synced, and mirrors `document.documentElement.lang`. Engine messages and citations intentionally stay in the payer guide's language; French mode shows a one-line note saying so.
- **Charts:** `components/charts/SvgCharts.tsx` — donut, horizontal bars, two-series trend, KPI card, empty state. Pure SVG/CSS, accessible (`role="img"` + aria-label + `<title>`), no dependencies.
- **PDFs:** all client-side (jsPDF). Submission packet (PHI re-hydrated locally at render time — never server-side), bilingual EN/FR consent sheet, appeal letter, 1-page executive report (live + network variants with provenance banner).

---

## 11. Analytics & Reporting

Pure metrics module (`lib/analytics/metrics.ts`) over `StoredCase[]`:

- Outcome funnel + first-pass approval rate (null until a decision exists — never a fabricated 0%).
- **Live denial-driver Pareto by re-linting** every open case with the deterministic engine (N05, FREQ-CAP, RAD-MISS, RAD-STALE, PERIO-MISS) plus recorded denial codes on denied cases.
- Weekly Monday-anchored dollars at risk vs recovered; median submitted→decision cycle time (`statusHistory` first, `submittedAt`→`decisionDate` fallback); evidence-freshness compliance.
- Side-by-side (never blended) benchmark comparison against the fictional network.
- Exports: RFC-4180 CSV (live cases / filtered clinics) with formula-injection neutralization and no notes column; 1-page executive PDF with KPIs, funnel/comparison, top drivers, recommended actions and the non-SaMD footer.
- DSO view: KPIs volume-weighted by pre-auth volume; denial-driver Pareto derived dynamically from the active Province/PMS filters; sortable benchmark table.

Full detail: `docs/ANALYTICS_SPEC.md`.

---

## 12. API Reference

| Route | Method | Auth | Success | Errors |
| --- | --- | --- | --- | --- |
| `/api/policies` | GET | — | `{ defaultPackId, packs: PackSummary[] }` | — |
| `/api/lint` | POST | rate limit | `{ evaluation, latencyMs }` | 429, 415, 413, 400 (paths only), **422 unredacted_phi** (types only), 404 unknown pack |
| `/api/narrative` | POST | rate limit | `{ narrative, ai, evaluation, latencyMs }` | as above + 500 |
| `/api/appeal` | POST | rate limit | `{ letter, appeal{deadline,…}, ai, evaluation, latencyMs }` | as above |

Guard order (identical for all POSTs): rate limit → content-type → size cap → JSON parse → **PHI firewall** → Zod → handler → latency-stamped JSON. Error bodies echo schema *paths* and PHI *types*, never values.

---

## 13. Testing Strategy

**179 tests, 13 suites, all green on `main`.** Four gates gate every merge: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build` — plus a production-server smoke test per sprint.

| Suite | Tests | Covers |
| --- | --- | --- |
| rules-engine | 36 | pack validation, exclusions, frequency (incl. overflow attribution), evidence staleness, age tiers, scoring, deadline math |
| analytics | 16 | re-lint Pareto accuracy, seed exclusion, cycle-time math, dynamic DSO Pareto, CSV injection + Zero-PHI, exec-PDF smoke |
| tracker-dso | 15 | StoredCase backward compatibility, seed-once lifecycle, DSO filters/aggregations purity |
| api-firewall | 14 | 422 rejections (nested PHI), validation, 415/413, rate limit per-IP, unknown pack |
| payer-gateway | 14 | CDAnet/X12/OCF serialization, Plan 3333333, zero-PHI wire payloads, tamper rejection, deterministic status + reference IDs |
| phi-scrubber | 13 | round-trips on all seed cases, spoofed formats, token reuse |
| ui-helpers | 13 | odontogram model, fix-gap round-trip, formatting, patient block |
| security-ai-storage | 12 | rate limiter, AI fallback/delimiters/max-tokens, storage corruption tolerance |
| copay-calculator | 12 | estimate math, per-province lines, CSV import errors |
| i18n | 11 | key parity, non-empty, exact French terms + accents, fallback safety |
| ui-regressions | 9 | site-less history, multi-procedure seeds, token colors, dedup header |
| image-sanitizer | 6 | magic-byte rejection (spoofed MIME/EXE), oversize, allowlist |
| appeal-scrub | 5 | combined-payload scrub, no token collisions, round-trip |

Discipline: engine messages, citations and API contracts are frozen — UI work must not break domain tests; every PR review round added regression tests for the finding.

---

## 14. Configuration & Deployment

- **Env (server-only):** `FIREWORKS_API_KEY` (empty → deterministic fallback), `FIREWORKS_MODEL` (default `accounts/fireworks/models/deepseek-v4p1-flash-1017`), `RATE_LIMIT_PER_MINUTE` (default 30). See `.env.example`; `.env.local` is gitignored.
- **Repo hygiene:** `.prompts/` (sprint prompt records), `PROMPTS.local.md`, `nexus-proof-raw/` and `.env.local` are gitignored and never staged; `NEXUS_LOG.md` records high-level sprint outcomes only.
- **Deployable anywhere Next.js runs** (Vercel-ready: Node runtime, no edge requirements, streaming-free, standard env vars). Client-side features degrade gracefully (localStorage, Web Speech, clipboard).

---

## 15. Extension Points

1. **Real payer adapters** — implement `PayerGatewayAdapter` against a certified clearinghouse; the sandbox and all wire contracts already define the seam.
2. **Policy Pack Studio** — visual pack authoring with live Zod validation and simulation against demo cases (brainstormed, not built).
3. **Batch day-sheet intake** — batch-lint a day's appointments into the pipeline tracker.
4. **Treatment-path optimiser** — rank covered alternatives for blocked cases with cost/co-pay comparison.
5. **Server-side persistence** — `StorageAdapter` is an interface; a multi-tenant backend can replace `LocalBrowserStorageAdapter` without touching domain logic.

---

## 16. Known Limitations

- Scrubber detection is pattern-based (labels for DOB/name, patterns for IDs) — a best-effort safety net, not a de-identification guarantee.
- Rate limiting is per-instance (single-process demo tier); a shared store is needed for strict global limits.
- CSP allows inline scripts (Next.js hydration without nonce-based proxy).
- Tracker seed dates are fixed (2026), so live countdowns shift with the real clock — by design, but demos should be checked near judging time.
- Pack values are illustrative and must be re-verified against payer documentation before any real use.

---

*PreAuthOS is an administrative documentation aid — not a medical device (non-SaMD). Policy rules and fee guides are illustrative. The payer gateway is simulated; the DSO dataset is fictional. Not affiliated with or endorsed by any payer.*
