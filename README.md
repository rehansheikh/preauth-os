# PreAuthOS

> **Live Demo:** https://preauth-os.vercel.app — zero login required.

A **privacy-first, rule-backed AI pre-authorization engine** for healthcare. PreAuthOS checks a dental or rehab pre-authorization request against the payer's rules **before** it is submitted — flagging stale X-rays, missing perio charts, frequency-limit violations and hard exclusions, citing the exact policy clause for each — then drafts the narrative or appeal letter.

It launches into **Canadian dental** (CDCP 2026) and scales across healthcare by loading payer rules from pluggable **Policy Packs**.

---

## The problem

- **7.73M+ cumulative CDCP enrollees** (Health Canada, Nov 2026) — millions of Canadians now rely on the Canadian Dental Care Plan.
- **~50% denial rate on complex pre-authorizations** (CDCP Annual Report & Canadian Dental Association, Oct 2026) — most first-pass denials are **documentation failures** (stale radiograph, missing 6-point periodontal chart, frequency cap never checked), not coverage disputes.
- Every denial triggers a reconsideration loop measured in weeks, during which patients cancel treatment and clinic production is lost.

PreAuthOS moves the payer's rules to the moment of booking. The same engine runs on any payer's Policy Pack, so the architecture extends from dental to physio/rehab (Ontario HCAI OCF-18), US dental PPOs, and beyond.

---

## What's live — 5 modules

### 1. Readiness Studio
- **32-tooth Canadian FDI odontogram** (click a tooth to set the site; swaps to an **OCF-18 body-region selector** for the HCAI rehab pack).
- Live readiness score (0–100) with cited pass / warn / fail / info checklist and 1-click **Fix Gap** buttons that jump failing evidence red → green.
- **Voice dictation** via Web Speech (degrades gracefully when unsupported).
- **Split Privacy Shield** — Local Clinic View (PHI) vs. Outbound AI Payload (Zero-PHI tokens) — with a live **"Test Server Firewall"** button that demonstrates the real **HTTP 422** rejection of unredacted PHI.
- **Radiograph / photo uploader**: JPEG/PNG allowlist enforced by MIME + magic bytes, 5 MB cap, canvas re-encode that **strips EXIF** and embedded payloads, plus a one-click labelled synthetic sample.
- **1-click Submission Packet PDF** — re-hydrated patient header (local only), procedures, readiness audit with citations, narrative, sanitized attachment pages, non-SaMD footer.
- **EDI / API Sandbox Inspector** — CDAnet v4 Transaction 03/23 (Plan 3333333), X12 278, and HCAI OCF-18 wire payloads with a "Run Sandbox Round-Trip" simulated adjudication (`simulated: true`).

### 2. Co-Pay Estimator
- Illustrative **Ontario / British Columbia / Alberta** fee rows (inline-editable), clinic **CSV import** with line-level error reporting, co-pay tier selector.
- Visual **stacked cost waterfall** (payer pays / patient co-pay / balance billing).
- **Bilingual EN/FR Consent Sheet PDF** — payer grid fee, clinic fee, payer pays, co-pay, balance-billing and total out-of-pocket, with signature lines.

### 3. Denial Appeals
- **N05 decoder** and quick-picks (incomplete radiographs, missing perio chart, frequency limit) or paste any rejection text; plain-language decoder.
- Live **60-day reconsideration deadline countdown** from the decision date.
- **Collision-free scrubbing** — notes and denial reason are scrubbed as one payload so token indices never clash.
- Reconsideration letter via `/api/appeal` on a scrubbed payload, locally re-hydrated and editable, downloadable as an **Appeal Letter PDF**.

### 4. Pre-Auth Pipeline Tracker
- **`localStorage` only, Zero-PHI** — de-identified titles and tokenized notes; zero raw PHI stored.
- Lifecycle **`statusHistory`** (Draft → Ready → Submitted → Approved / Denied), inline transitions and KPI cards (Dollars at Risk, Approved/Recovered, Urgent < 15 days, Avg Readiness).
- Live **12-month approval validity** and **60-day appeal clocks**, "Open in Appeals" hand-off, one-time demo seeding with Reset Demo / Clear All Local Data.

### 5. Analytics & DSO HQ
- **`My Clinic (Live)` vs. `DSO Network (Demo)`** toggle — the two data sources are **never blended** (Rule 8); live mode excludes demo seeds by default with an explicit amber provenance pill when included.
- Outcome funnel + first-pass rate, exact denial-driver Pareto, weekly Dollars at Risk vs. Recovered trend, median cycle time, evidence-freshness compliance, recommended actions.
- **Pure SVG/CSS charts** — zero chart libraries.
- **Formula-safe CSV export** (RFC-4180, Excel-injection neutralized, no notes column) and a **1-page Executive Summary PDF**.
- DSO HQ: fictional 15-clinic Canadian dataset with province / PMS filters and dynamic denial drivers.

### Across every module
- **Bilingual `EN | FR` UI** — typed i18n catalog (`src/lib/i18n/catalog.json` + wrapper), compile-time key parity, Canadian dental/healthcare French terminology (Studio de conformité, Masquer les RPS, Zéro-RPS).
- **Front-Desk Privacy Blur (`Ctrl / Cmd + Shift + L`)** — blurs patient identifiers, Privacy Shield local view, clinical notes and re-hydrated narratives on shared monitors.

---

## Why it's different

- **Zero-PHI by design.** Patient identifiers are tokenized in the browser (`[PATIENT_NAME]`, `[CDCP_ID]`, …) before anything leaves it. The server runs a PHI firewall and rejects unredacted payloads with **HTTP 422**. PDFs re-hydrate PHI locally at render time only.
- **Rule-backed, not vibes.** A deterministic engine produces the readiness score and pass/warn/fail items, each with a policy citation. The LLM only writes prose grounded in those results.
- **Works without an API key.** Fireworks AI is optional. Without a key, narratives and appeals come from deterministic templates.

## Policy Packs

| Pack | Code system | Status |
| --- | --- | --- |
| `cdcp-2026`: Canadian Dental Care Plan 2026 | CDA | primary |
| `sunlife-private`: Canadian private group dental | CDA | secondary |
| `us-delta-dental`: US dental PPO | CDT | experimental |
| `ontario-hcai-rehab`: Ontario OCF-18 physio/rehab | HCAI | experimental |

All pack values are **illustrative** and must be verified against official payer documentation.

## API

| Route | Purpose |
| --- | --- |
| `GET /api/policies` | List available Policy Packs |
| `POST /api/lint` | Deterministic readiness evaluation |
| `POST /api/narrative` | Pre-auth narrative (AI or template) |
| `POST /api/appeal` | Reconsideration letter + appeal deadline |

Every POST route has Zod validation, a per-IP rate limit, body size limits and the PHI firewall. Logs contain metadata only (route, status, latency, error class — never clinical payloads).

---

## Dual Fireworks Nexus Integration

### 1. Built **WITH** Fireworks Nexus
PreAuthOS was designed, built and tested with **`nexus claude` (Nexus Auto: Open + Closed)** across **GLM 5.3**, **DeepSeek V4.1 Flash**, and **Claude Opus 5.5** — for both product brainstorming and full-stack coding across every sprint. Every change shipped through pull requests with a full verification gate:

- **`npm test`: 181 / 181 passing** (13 test files) — including rules-engine, Zero-PHI scrubber/firewall, PDF layout, payer-gateway wire contracts, analytics, i18n parity and AI-client tests.
- **`npm run lint`**, **`npm run typecheck`**, **`npm run build`** — all clean.
- **SonarQube Cloud Quality Gate passed** — duplication on new code held ≤ 3% (enforced in `CLAUDE.md`).

### 2. Powered **BY** Fireworks Nexus at runtime
- **`FIREWORKS_MODEL=auto`** routes submission narratives and reconsideration letters through the **Fireworks Nexus router (Nexus Auto)**, which dynamically selects a model — e.g. `deepseek-v4p1-flash-1214-ultrafast`. The resolved model id returned by Fireworks is surfaced in the UI latency pill.
- Runs behind a **server-side Zero-PHI firewall** (scrubbed payloads only; `FIREWORKS_API_KEY` is server-only; prompts wrap user-derived text in `<clinical_notes>` / `<denial_reason>` XML delimiters treated strictly as data) with **automatic deterministic fallback** when no key is configured or the upstream call fails.

---

## Getting started

```bash
git clone https://github.com/rehansheikh/preauth-os.git
cd preauth-os
npm install
cp .env.example .env.local   # optional: add FIREWORKS_API_KEY (FIREWORKS_MODEL=auto)
npm run dev
```

```bash
npm test        # Vitest
npm run lint    # ESLint
npm run typecheck
npm run build   # production build
```

## Stack

Next.js 16 (App Router) · TypeScript (strict) · Tailwind CSS v4 · Zod 4 · Vitest 5 · jsPDF · Lucide

## Documentation

- [System Design](docs/SYSTEM_DESIGN.md) — architecture, data model, security & privacy design, API reference, testing strategy ([PDF](docs/SYSTEM_DESIGN.pdf) · [architecture diagram](docs/diagrams/architecture.svg))
- [Analytics Spec](docs/ANALYTICS_SPEC.md) — the Analytics & DSO HQ capability
- [Nexus Build Log](NEXUS_LOG.md) — high-level sprint-by-sprint record (no raw prompts, keys or billing data)

## Buildathon Rule 4 & Rule 8 Disclosures

**Rule 4 — original work.**
- Prior **market research** was noted before the build (problem framing and public statistics only). **100% of the code, policy packs, specs and tests** in this repository were built during the buildathon window (**Dec 14–20**).
- Open-source stack credited: Next.js, React, TypeScript, Tailwind CSS, Zod, Vitest, jsPDF, Lucide. All policy packs and fee guides are our own illustrative encodings — no association fee-guide copyright is reproduced.

**Rule 8 — honesty about data and results.**
- **Measured results** (test counts, build/lint/typecheck status, latency pills, readiness scores produced by the deterministic engine on demo cases) are clearly separated from **illustrative rules and fees**.
- All policy-pack rules, fee guides, frequency limits and co-pay tiers are **illustrative** for demonstration and cite their pack source/version; verify against the payer's current official documentation.
- The **15-clinic DSO dataset is fictional**; all demo cases and the sample radiograph are synthetic.
- **`SandboxPayerGateway` is a simulator** — every payload and acknowledgement is marked `simulated: true`; there is no live insurer connectivity.
- **Live vs. illustrative analytics are never blended** — the DSO Network (Demo) column is always labelled and demo seeds are excluded from live metrics by default.
- **Zero private prompts, API keys, tokens, headers or billing/credit data** are committed; `.prompts/`, `.env.local` and local proof artifacts are gitignored.

## Disclaimer

PreAuthOS is an administrative documentation aid. It is **not a medical device (non-SaMD)** and does not diagnose, treat or give clinical advice. Fee guides and policy rules are illustrative. The project is not affiliated with or endorsed by any payer. All demo data is fictional.

## Team

- [@rehansheikh](https://github.com/rehansheikh)
