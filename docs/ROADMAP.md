# PreAuthOS — Roadmap

| | |
| --- | --- |
| **Project** | PreAuthOS — Privacy-First, Rule-Backed AI Pre-Authorization Engine for Healthcare |
| **Repository** | `github.com/rehansheikh/preauth-os` |
| **Status** | Living document — brainstorm recorded 2026-12-16 |
| **Updated** | 2026-12-16 (after Sprint 8.1 merged on `main`) |
| **Related** | `docs/SYSTEM_DESIGN.md` · `docs/ANALYTICS_SPEC.md` · `CLAUDE.md` · `NEXUS_LOG.md` |

> **What this document is.** A record of the next-feature brainstorm so the ideas are not lost between sprints. Nothing here is committed scope until a sprint prompt is written and a branch is cut. Items are ordered by readiness, not by promise.

---

## 1. Shipped baseline

Sprints 1–8.1 are merged on `main` (179/179 tests):

- Deterministic rules engine + `PolicyPackSchema` with **4 illustrative packs**: `cdcp-2026` (primary), `sunlife-private`, `us-delta-dental`, `ontario-hcai-rehab`.
- 5 live tabs: Readiness Studio · Co-Pay Estimator · Denial Appeals · Pre-Auth Tracker · Analytics & DSO HQ.
- Client-side Zero-PHI scrubber + server 422 PHI firewall; Zod-validated, rate-limited APIs (`/api/policies`, `/api/lint`, `/api/narrative`, `/api/appeal`).
- 4 client-side PDFs; simulated payer gateway (CDAnet v4 03/23, X12 278, OCF-18); EN/FR bilingual UI with a typed JSON catalog; SonarQube Quality Gate rule in `CLAUDE.md`.

---

## 2. Next up — Sprint 9 candidates (brainstormed 2026-12-16)

These two items were brainstormed as a pair for Sprint 9. They are complementary: one consumes the payer's answer, the other lets clinics author the rules the engine checks against.

### 2.1 Client-Side Sun Life EOB / Denial Parser

**Status:** Candidate — awaiting sprint sign-off · **Effort:** Medium

**Problem.** Today a denial arrives as a PDF/letter and a front-desk user retypes the reason into the Denial Decoder. That is slow, error-prone, and invites PHI to be pasted into tools that are not browser-local.

**Proposed scope.**

- Paste text or upload a Sun Life Explanation of Benefits (EOB) / denial letter; parse **100% in the browser** (text layer only — no OCR, no server call). Parsed fields: claim/patient identifiers (kept local only), procedure codes, decision (approved / partial / denied), denial code(s) and reason text, amounts (billed / paid / patient responsibility), decision and service dates.
- Reuse the existing client-side scrubber (`src/lib/phi-scrubber.ts`, `scrubPhi`) so any downstream use of the text (e.g. drafting a letter) stays Zero-PHI; tokenized text never leaves the browser unless scrubbed.
- Auto-route a decoded denial into the existing Denial Appeals flow (`src/lib/ui/appeal-utils.ts`): plain-language decoder, reconsideration deadline countdown from the parsed decision date, and a pre-filled reconsideration letter.
- Optional one-click hand-offs: "Open in Appeals" (loads parsed denial into the Appeal Builder) and "Update Tracker row" (matches an existing local `StoredCase` by payer reference, updates status / denial code / decision date via the existing `statusHistory` pattern).
- **"Load Sample Synthetic EOB"** button with a clearly labelled fictional sample (Rule 8: synthetic, never presented as a real payer document).

**Design constraints.**

- Parsing is a pure, deterministic module (e.g. `src/lib/eob/parser.ts`) with a Zod-validated parsed-EOB shape — same input, same output; no AI dependency, so it works without an API key.
- Zero-PHI: parsing and storage stay in browser memory/localStorage (tokenized notes and de-identified titles only, matching the tracker's existing storage rules). Any future server call must go through the scrubber + 422 firewall.
- Sun Life EOB layout is illustrative; the parser must degrade gracefully to "fields not recognised — paste the denial reason manually" rather than guess.

**Tests to add.** Parser fixtures for approved / partial / denied EOBs; date and amount extraction; unknown-layout fallback; scrubber integration (no raw PHI in serialized output); tracker update pure function.

### 2.2 Policy Pack Studio + NIHB Pack

**Status:** Candidate — awaiting sprint sign-off · **Effort:** Medium–Large

**Problem.** Packs are JSON files edited by developers; a clinic or payer analyst cannot see, tweak or simulate rules, and the engine has only 4 packs. A visual workbench makes the "pluggable Policy Packs" claim concrete and demoable.

**Proposed scope.**

- **5th pack: `nihb-dental`** — Indigenous Services Canada NIHB dental benefits, encoded as an **illustrative** `PolicyPack` JSON (`src/rules/packs/nihb-dental.json`), with source/version citations and the same illustrative-fee framing as the other packs. Must pass every `PolicyPackSchema` refinement (no duplicate procedure codes, evidence↔gate consistency, covered ∩ excluded = ∅) and get its own test file, like the existing packs.
- **Policy Pack Studio panel/tab:** list packs, inspect procedures, evidence gates, frequency caps, age tiers, exclusions and co-pay tiers; edit values; **live Zod validation** against `PolicyPackSchema` with precise error messages; **simulate** the edited pack against demo cases (before/after readiness score and checklist diff) using the existing `evaluateCase()` engine; export as JSON.
- **Custom pack import/export:** import a user-authored pack JSON in the browser, validate with Zod (`safeParse`) before it can be used, preview and export. Custom packs are **browser-local** (localStorage) — they never overwrite the bundled pack files and are clearly badged as "custom · unverified" (Rule 8: illustrative/bundled vs user-authored never blended in analytics or citations).
- Pack switching remains the existing header switcher; custom packs appear only in the local browser that imported them.

**Design constraints.**

- Schema and engine are the source of truth — the Studio is a thin UI over `PolicyPackSchema` (`src/rules/schema.ts`) and `evaluateCase()` (`src/rules/engine.ts`); no parallel rule logic in the UI.
- All new UI strings go into `src/lib/i18n/catalog.json` as paired `{ "en", "fr" }` entries (SonarQube gate: no parallel TS literals; `catalog.json` + typed wrapper in `messages.ts`).
- Export/import helpers are pure functions, unit-tested; imported JSON is untrusted input (Zod-validated, size-capped, never executed).
- NIHB pack values are illustrative and must be verified against official NIHB documentation — same disclaimer as every pack.

**Tests to add.** `nihb-dental` pack validity + rule behaviour; pack import/export round-trip; schema rejection cases (duplicate codes, evidence mismatch, covered∩excluded); simulation diff purity.

---

## 3. Backlog — unscheduled

Brainstormed earlier (2026-12-15), not scheduled. Kept here so they are not lost.

| Idea | One-liner | Effort |
| --- | --- | --- |
| **Day-Sheet Batch Intake** | Import a day's appointment list, batch-run the engine, flag ready / blocked / at-risk, bulk Fix Gap, push to the Pipeline Tracker. | Medium |
| **Treatment-Path Optimiser** | For blocked/weak cases, rank compliant alternatives (e.g. N05 implant → covered partial denture) with cost and co-pay across tiers: "cheapest compliant" vs "fastest approval". | Medium + alternatives dataset |
| **Payer Connect (async + EOB)** | Extend the sandbox gateway with a submit → pending → webhook/poll lifecycle and a CDAnet txn 23 EOB parser that auto-updates tracker rows (simulated, `simulated: true`). | Medium |
| **Hash-chained audit ledger** | Append-only local audit log of case edits / submissions / status changes, exportable as a compliance report. | Small–Medium |

Already shipped from the earlier quick-wins list: EN/FR UI toggle (Sprint 8).

---

## 4. Guardrails every roadmap item inherits

1. **Zero-PHI** — client scrub before any fetch; server 422 firewall before Zod; no raw PHI in localStorage, CSV, logs or server paths.
2. **Rule 8** — live vs illustrative data never blended; synthetic/demo datasets clearly labelled; payer gateway always `simulated: true`.
3. **Non-SaMD + illustrative-fee disclaimers** on the UI footer and every PDF; pack values cite source and version.
4. **SonarQube Quality Gate** — duplication on new code ≤ 3% (static/i18n datasets live in `.json`, not parallel TS literals; extract shared helpers), low cognitive complexity, zero unused vars/imports, zero security hotspots.
5. **API inputs** are Zod-validated (`safeParse` → 400); mutating routes enforce the IP rate limiter.
6. **jsPDF Helvetica** has no glyphs for `→ ≤ ≠` — map to ASCII in any new PDF text.

---

## 5. Decision log

| Date | Decision |
| --- | --- |
| 2026-12-16 | Brainstorm recorded here: Sprint 9 candidates = Client-Side Sun Life EOB / Denial Parser + Policy Pack Studio / NIHB Pack. Not yet started; scope to be confirmed in a sprint prompt. |
