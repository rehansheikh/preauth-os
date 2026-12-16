# NEXUS_LOG

High-level build log for the Nexus hackathon. One entry per sprint: date, feature and outcome.
No raw prompts, API keys or billing data (see `CLAUDE.md`).

---

## Sprint 1 — 2026-12-15 — Core Engine, Security Layer & Verified Tests

**Feature**
- Scaffolded Next.js 16 (App Router, Cache Components) + TypeScript strict + Tailwind v4 + Lucide + Zod 4 + Vitest 5.
- Repo hygiene: private artifacts gitignored; project conventions in `CLAUDE.md`.
- `PolicyPack` Zod schema plus 4 illustrative packs: **CDCP 2026** (primary, CDA), Canadian private group dental (CDA), US dental PPO (CDT), Ontario HCAI OCF-18 rehab.
- Deterministic rules engine: readiness score 0–100, pass/warn/fail/info items with exact citations, frequency violations, hard-exclusion alerts (CDCP N05), no-preauth notices, co-pay tiers, appeal and approval date helpers.
- Client-side Zero-PHI scrubber (name, DOB, CDCP ID, phone, email, postal code → reversible tokens) and a `containsRawPhi` server firewall.
- Hardened API: `GET /api/policies`, `POST /api/lint|narrative|appeal`. Each POST has Zod validation, a per-IP sliding-window rate limit, size and content-type limits, a PHI firewall (**422**), metadata-only logs and measured latency.
- Swappable AI client: Fireworks (server-only key, capped `max_tokens`, `<clinical_notes>` delimiters) with a deterministic zero-key fallback.
- Security headers (CSP, HSTS, XFO DENY, nosniff, no-referrer), PWA manifest, non-SaMD and illustrative-fee disclaimers, browser-local storage adapter, 3 fictional seed cases.

**Model / Outcome**
- Claude Code + Fireworks Nexus (Nexus Auto: Open + Closed).
- ✅ `npm test`: 74/74 passing · ✅ `npm run build` · ✅ `npm run lint` · ✅ `tsc --noEmit`
- Prod smoke test: security headers present; raw PHI → HTTP 422; server logs contain metadata only.

---

## Sprint 2 — 2026-12-15 — PR #1 Code-Review Fixes

**Feature**
- Prompt-injection hardening: payer-supplied `denialReason` moved out of the trusted `<policy_context>` into a sanitized, untrusted `<denial_reason>` XML block; appeal system prompt now treats `<denial_reason>` and `<clinical_notes>` strictly as data.
- `Permissions-Policy` microphone relaxed to `(self)` for Sprint 2 voice dictation (Web Speech).
- CDCP 2026 pack accuracy: crowns now require a 6-point perio chart; extra scaling now requires a radiograph; age-tiered scaling thresholds added (0–11: 0.5 units, 12–16: 1 unit, 17+: 4 units / 12 months) with pediatric unit tests.
- Fireworks default model updated (`deepseek-v4p1-flash-1017`, ultrafast router noted in `.env.example`).
- Rate-limiter client IP precedence: `x-vercel-forwarded-for` → `x-real-ip` → `x-forwarded-for`.
- README clone URL switched to HTTPS; Sprint 1 model attribution corrected.

**Model / Outcome**
- Claude Code + Fireworks Nexus (Nexus Auto: Open + Closed).
- ✅ `npm test` · `npm run lint` · `npm run typecheck` · `npm run build` all pass.

---

## Sprint 3 — 2026-12-15 — Phase 2 Hero UI (Readiness Studio)

**Feature**
- App shell: sticky header with brand mark, live 4-pack policy switcher and demo role switcher (Dentist / Front Desk / DSO HQ, zero login); 5-tab navigation with clean Sprint 4/5 placeholders; persistent non-SaMD + illustrative-fee footer.
- Interactive 32-tooth Canadian FDI odontogram (SVG, accessible labels/tooltips, status colors incl. prior crown <8 yrs, implant/N05, missing, selected) that drives live `evaluateCase()` re-runs; HCAI pack swaps it for an OCF-18 body-region selector.
- Readiness Studio: 3 one-click demo scenarios + New Case reset; clinical input panel (PHI fields badged Browser-Local Only, pack-driven procedure & evidence-age inputs, prior-history chips, notes with Web Speech dictation that degrades gracefully); live readiness gauge + cited pass/warn/fail/info checklist with 1-click Fix Gap buttons (failing evidence jumps red → green).
- Privacy Shield inspector: split Local Clinic View (PHI) vs Outbound AI Payload (Zero-PHI) with color-highlighted tokens, plus a live "Test Server Firewall" button that demonstrates the real HTTP 422 rejection (identifier types only).
- AI Copilot: Run Server Lint and Generate Submission Narrative on scrubbed payloads, measured latency pills (Fireworks / Deterministic Fallback), locally re-hydrated editable narrative via `restorePhi()`, 1-click copy.
- Engine items now carry structured `evidenceKind` so Fix Gap targets the exact check.

**Model / Outcome**
- Claude Code + Fireworks Nexus, **Ultra-fast mode** (Nexus Auto: Open + Closed).
- ✅ `npm test` (91/91) · `npm run lint` · `npm run typecheck` · `npm run build` all pass.
- Prod smoke test: studio renders with all panels; unredacted demo payload → live HTTP 422.

---

## Sprint 4 — 2026-12-15 — Sprint-3 PR Review Fixes (Hero UI)

**Feature**
- Studio case mapping extracted to a pure `case-input` module; site-less history entries (e.g. scaling 43424) are preserved and demo-extra-scaling again triggers pre-auth.
- Multi-procedure seeds now evaluate every line: demo-crown-46 runs both the core (25711) and crown (27211), showing the stale radiograph on both plus the crown's missing 6-pt perio chart; primary stays editable via the dropdown and linked lines toggle/exclude cleanly (site sync keeps same-tooth lines together).
- Privacy Shield token colors fixed: `tokenClass` now strips both brackets and index suffixes (moved to `highlight.ts`, unit-tested) so every PHI type renders its distinct color.
- Hygiene: "PHY"→"PHI" placeholder typo fixed; copilot lint/narrative state resets on case/pack switch or New Case (panel keyed on a caseKey counter — no setState-in-effect); /api/narrative HTTP and network errors surface inline; the identifier header is no longer duplicated when seed notes already carry identifiers (inline mentions like "Mr. Avery" preserved).

**Model / Outcome**
- Claude Code + Fireworks Nexus (Nexus Auto: Open + Closed).
- ✅ `npm test` (100/100, incl. 10 new regression tests) · `npm run lint` · `npm run typecheck` · `npm run build` all pass.

---

## Sprint 5 — 2026-12-15 — Phase 3: Safe Media, Client-Side PDFs, Estimator & Appeal Builder

**Feature**
- Safe attachment uploader: JPEG/PNG allowlist enforced by MIME type AND magic bytes (FF D8 FF / 89 50 4E 47), 5 MB cap, canvas re-encode that strips EXIF/embedded payloads and resizes to payer-friendly dimensions; 1-click synthetic labeled demo X-ray for judging the PDF flow. Attachments live in browser state and clear on case switch.
- Client-side PDF generator (jspdf, 100% browser): (1) payer-ready pre-auth submission packet — re-hydrated patient header (local only), procedures + FDI sites, deterministic readiness audit with citations, narrative, dedicated sanitized attachment pages, persistent non-SaMD footer; (2) 1-page bilingual (EN/FR) patient financial consent sheet with payer grid / clinic fee / payer pays / co-pay / balance-billing / total out-of-pocket and signature lines; (3) reconsideration letter PDF.
- Co-Pay & Fee-Guide Estimator tab: illustrative ON/BC/AB fee rows (invented, no association copyright), inline-editable fees, clinic CSV import with line-level error reporting, co-pay tier select, visual cost waterfall, 1-click EN/FR consent PDF download.
- Denial Decoder & 60-Day Appeal Builder tab: quick-pick common denials (N05, incomplete radiographs, missing perio chart, frequency limit) or custom text, plain-English decoder, live reconsideration deadline countdown, letter generation via POST /api/appeal on scrubbed payloads with latency pill, local restorePhi, Copy and PDF download.

**Model / Outcome**
- Claude Code + Fireworks Nexus (Nexus Auto: Open + Closed).
- ✅ `npm test` (117/117, incl. copay-calculator and image-sanitizer suites) · `npm run lint` · `npm run typecheck` · `npm run build` all pass; prod smoke test renders uploader, packet download and new tabs.

---

## Sprint 5.1 — 2026-12-15 — Sprint-5 PR Review Fixes

- AppealBuilder now scrubs notes + denial reason as one combined payload (`scrubAppealPayload` in appeal-utils) so token indices never collide, and restores the letter with the single merged vault (unit-tested).
- jsPDF layout hardening: font set before text measurement, per-line pagination, dynamic footer clearance above the page-number line, consent table wraps every column with max-line row advance, and proper French accents restored (Écart, payé, À LA CHARGE, fondée).
- Bug fixes: New Case now clears attachments; EstimateLine carries `province` and the estimator matches rows by province:code so ALL mode shows per-province math; ON:27211 + ON:25711 preselected on tab open.
- UX: AppealBuilder keyed on caseKey (stale letters cleared, seeded with the N05 demo denial date/reason); sample X-ray stamps the currently selected tooth.
- ✅ npm test (123/123) · lint · typecheck · build all green.

---

## Sprint 6 — 2026-12-15 — Phase 4: Payer Gateway, Tracker, DSO HQ — all 5 tabs live

**Feature**
- Swappable PayerGatewayAdapter + SandboxPayerGateway simulator (simulated: true, disclosure banners, no live-connectivity claims) with deterministic Zod-validated wire serializers: CDAnet v4 Transaction 03/23 (CDCP via Sun Life, Plan 3333333; Sun Life group), X12 278 (US PPO), and HCAI OCF-18. Deterministic sandbox adjudication derived from the rule engine (approved at 100, pending_review with warnings, rejected N05 when blocked) with stable reference IDs and "Run Sandbox Round-Trip" modal in the Studio.
- Pre-Auth Pipeline Tracker: backward-compatible StoredCaseSchema (status, value, dates, denial code, payer ref), 4 fictional Zero-PHI starter cases across every lifecycle state, live 12-month validity and 60-day appeal countdowns, KPI cards (Dollars at Risk, Approved/Recovered, Urgent <15 days, Avg Readiness), status filter pills, inline Draft→Ready→Submitted→Approved/Denied transitions, Open in Appeals (loads the stored case), Save to Tracker from the Studio, Reset Demo Pipeline and Clear All Local Data.
- DSO HQ: fictional 15-clinic Canadian dataset (Dentrix/ABELdent/Cleardent across ON/BC/AB/QC) with weighted first-pass approval KPIs (before/after lint), production protected, appeal deadlines, staff hours saved; province + PMS filters, sortable benchmark table, Top Denial Drivers breakdown, clear illustrative-data banner.
- All 5 tabs live (badges/placeholders removed); DSO HQ role pill switches to the DSO tab and back.

**Model / Outcome**
- Claude Code + Fireworks Nexus, **Ultra-fast mode** (Nexus Auto: Open + Closed).
- ✅ `npm test` (151/151, incl. payer-gateway contract tests and tracker/DSO aggregation tests) · `npm run lint` · `npm run typecheck` · `npm run build`; prod smoke test: all tabs render, zero placeholders, APIs healthy.

---

## Sprint 6.1 — 2026-12-15 — Sprint-6 Polish Fixes

- Pipeline seeding is now one-time via a `preauthos:pipeline:init` flag (`seeded` | `cleared`): `ensurePipelineSeeded` runs on tracker mount and before a Studio save, Clear All Local Data stays empty across tab switches, Reset Demo restores the 4 seeds (unit-tested).
- PayloadInspector shows a sandbox acknowledgement only while it still matches the active payload (`ackState.key === payload.segmentPreview`) — editing the case or Fix Gap clears stale acks.
- Past deadlines render as "expired Nd ago" instead of negative days.
- ✅ npm test (152/152) · lint · typecheck · build all green.

---

## Sprint 7 — 2026-12-15 — Analytics & Reporting (Option A + Balanced)

**Feature**
- 5th tab renamed "Analytics & DSO HQ" with a `My Clinic (Live)` / `DSO Network (Demo)` toggle; role pill defaults Dentist/Front Desk → Live and DSO HQ → Demo. Spec saved to `docs/ANALYTICS_SPEC.md`.
- Live clinic analytics (pure module, re-lints stored cases): outcome funnel + first-pass rate, exact denial-driver Pareto (N05 / FREQ-CAP / RAD-MISS / RAD-STALE / PERIO-MISS), weekly Dollars at Risk vs Recovered, median cycle time (statusHistory first, date fallback), evidence-freshness compliance %, recommended actions, and a side-by-side (never blended) My Clinic vs Illustrative Network comparison strip.
- Rule 8 seed honesty: live mode excludes `pipeline-seed-*` by default; "Include 4 demo pipeline seeds" toggle; empty state offers 1-click "Preview with 4 demo pipeline cases"; amber provenance pill whenever seeds are included.
- DSO Network denial-driver Pareto is now dynamic — derived from the clinics matching the active Province/PMS filters.
- Backward-compatible `statusHistory` (status + ISO datetime) on StoredCaseSchema, appended on Studio saves and Pipeline Tracker transitions.
- Zero-PHI exports: RFC-4180 de-identified CSV (live cases + filtered network clinics) with Excel formula-injection neutralization and no notes column; 1-page Executive Summary PDF (live + network variants) with provenance header, KPIs, funnel/comparison, drivers, recommended actions, non-SaMD footer.
- PayloadInspector ack key now includes readiness score + verdict so Fix Gap invalidates stale sandbox acknowledgements.
- Charts: pure SVG/CSS primitives (donut, Pareto bars, trend line, KPI card, empty state) — zero chart libraries.

**Model / Outcome**
- Claude Code + Fireworks Nexus — Nexus routed both the product/analytics brainstorming and the implementation under **Ultra-fast mode** (Nexus Auto: Open + Closed).
- ✅ `npm test` (168/168, incl. 16 new analytics tests) · `npm run lint` · `npm run typecheck` · `npm run build`; prod smoke test: renamed tab + Studio intact, API healthy.

---

## Sprint 7.1 — 2026-12-15 — Sprint-7 Polish Fixes

- Executive PDF: funnel entries are pre-formatted strings (first-pass rate renders as "50%" or "N/A"), DSO arrows passed to jsPDF as ASCII "->" (no Helvetica mojibake), provenance banner wraps with a dynamic box height.
- TrendChart left padding widened to 64 so CAD axis labels never clip at x = 0.
- ✅ npm test (168/168) · lint · typecheck · build all green.

---

## Sprint 8 — 2026-12-15 — Bilingual EN/FR UI + Front-Desk Privacy Blur

**Feature**
- Typed i18n catalog (`src/lib/i18n/messages.ts`): `Locale = "en" | "fr"`, `fr` typed `Record<MessageKey, string>` so key parity is enforced at compile time; ~180 keys of natural Canadian dental/healthcare French (Studio de conformité, Estimateur de co-paiement, Appels de refus, Suivi des préautorisations, Masquer les RPS, Zéro-RPS, RPCS/FRC-18 terminology); `{name}` placeholder `fmt()` helper.
- `LocaleProvider` persists `preauthos:locale` via `useSyncExternalStore` (server snapshot "en" → zero hydration mismatches, no setState-in-effect), syncs `document.documentElement.lang`, and syncs across tabs via storage events; regulatory footer extracted to a client `<RegulatoryFooter />` that translates live.
- Header: accessible `EN | FR` segmented toggle plus a "Blur PHI / Masquer les RPS" front-desk privacy button bound to Ctrl/Cmd+Shift+L; patient identifier fields and the Privacy Shield's Local Clinic View blur (`blur-sm select-none`) with an amber "Privacy screen active" badge.
- UI chrome translated across all 5 tabs (tabs, roles, headings, CTAs, KPI labels, status badges, provenance pills, empty states, disclaimers, uploader errors, appeal decoder texts, DSO banner/table, payload inspector); Co-Pay consent PDF button matching the active language becomes primary teal; French mode shows the citation-language note next to the checklist. Engine messages, pack citations and API contracts unchanged (all prior tests intact).
- New `tests/i18n.test.ts` (11 tests): key parity, non-empty strings, exact French terms + accent coverage, t() fallback safety, fmt() substitution.

**Model / Outcome**
- Claude Code + Fireworks Nexus, **Ultra-fast mode** (Nexus Auto: Open + Closed).
- ✅ `npm test` (179/179, prior 168 intact) · `npm run lint` · `npm run typecheck` · `npm run build`; prod smoke test: SSR defaults to EN (server snapshot), toggle + Blur PHI render, `<html lang>` managed client-side.

---

## Sprint 8.1 — 2026-12-16 — SonarQube Duplication Fix (PR #6 Quality Gate)

**Feature**
- SonarQube Cloud failed PR #6's gate at 44.6% duplication on new code: `src/lib/i18n/messages.ts` held two ~340-line parallel `en`/`fr` object literals that triggered the TypeScript copy-paste detector.
- Strings moved to `src/lib/i18n/catalog.json` (289 paired `{ "en", "fr" }` entries, key order preserved, generated mechanically — no hand transcription) and `messages.ts` shrunk to a ~45-line typed wrapper.
- Compile-time safety preserved without weakening tests: `MessageKey` is the literal key union of the JSON import, and a `PairedCatalog` assignment guard fails the build if any entry lacks a locale (verified by deleting an `fr` value → TS2322 naming the key). Per-locale records stay mutable so the runtime fallback-chain test still passes.
- Audited every other Sprint 8 file's added lines for repeated ≥6-line blocks (stricter than SonarQube's ~10-line threshold): none found — no helper extraction required.
- `CLAUDE.md`: new SonarQube Quality Gate rule (duplication on new code ≤ 3% — static datasets in `.json`, not parallel TS literals; low cognitive complexity; zero unused vars/imports; zero security hotspots).

**Model / Outcome**
- Claude Code + Fireworks Nexus (Nexus Auto: Open + Closed).
- ✅ `npm test` (179/179, i18n suite 11/11 unmodified) · `npm run lint` · `npm run typecheck` · `npm run build` all pass.

## Live QA Fixes — 2026-12-16 — Playwright + Visual PDF QA on Vercel (branch `fix/live-qa-visual-bugs`)

**Feature**
- French Procedure dropdown: `procOptions` groups are now the stable enum `"covered" | "excluded"` with only the `<optgroup label>` translated — the EN-string group match left the dropdown empty in FR.
- DSO HQ: the 4 KPI cards render `{t(label)}` instead of raw i18n keys (`dso.kpiFirstPass`, etc.); the 8-column clinic benchmark table is full-width above the Denial Drivers section (no more clipping of `Revenue at risk` on desktop).
- Consent PDF: the teal divider now draws at `d.y - 8` with `d.y += 6` of clearance before the balance-billing row, so it sits between rows instead of striking through the text.
- Privacy blur: the Clinical notes textarea and the re-hydrated AI Copilot narrative textarea also get `blur-sm select-none` when the front-desk privacy screen is active.
- Tab switches (nav, role-pill shortcut, tracker hand-off) now scroll to the top of the page.

**Model / Outcome**
- Claude Code + Fireworks Nexus (Nexus Auto: Open + Closed).
- ✅ `npm test` (180/180, incl. new DSO KPI i18n regression test) · `npm run lint` · `npm run typecheck` · `npm run build`.

## Final Polish — 2026-12-16 — Reasoning-Model Headroom, Resolved Nexus Model & Judge-Ready README (branch `polish/final-readme-and-reasoning-cap`)

**Feature**
- Raised `MAX_TOKENS_CAP` 900 → 2400 in `src/lib/ai/client.ts` so reasoning models routed by Fireworks Nexus Auto (e.g. `deepseek-v4p1-flash-1214-ultrafast`) have headroom for both `reasoning_content` and full untruncated multi-procedure narratives (API schema bound of 4000 already accommodates it).
- `FireworksAIClient.generate()` now reads `data.model` from the Fireworks response and returns it when non-empty (else the configured model), and `latencyPill()` surfaces the resolved model id — so `FIREWORKS_MODEL=auto` shows the actual Nexus-selected model in the Studio and Appeal Builder latency pills. `.env.example` now documents `FIREWORKS_MODEL=auto`.
- Unit tests added in `tests/security-ai-storage.test.ts`: resolved-model surfacing (trimmed) + fallback to configured id when absent, and a cap-headroom assertion.
- `README.md` rewritten judge-ready: live demo link, CDCP problem summary, tour of all 5 live modules + bilingual EN/FR UI + privacy blur, Dual Fireworks Nexus integration (built with + powered by), docs links, Buildathon Rule 4 & Rule 8 disclosures, non-SaMD disclaimer.

**Model / Outcome**
- Claude Code + Fireworks Nexus (Nexus Auto: Open + Closed).
- ✅ `npm test` (181/181) · `npm run lint` · `npm run typecheck` · `npm run build` all pass.
