@AGENTS.md

# PreAuthOS — Project Conventions

PreAuthOS is a privacy-first, rule-backed AI pre-authorization engine for healthcare. It launches with Canada's CDCP 2026 dental rules and loads payer rules from pluggable Policy Packs (`src/rules/packs/*.json`).

## Repo hygiene (hard rules)

- **Never stage or commit** `.prompts/`, `.env.local`, `PROMPTS.local.md`, or `nexus-proof-raw/`. All four are in `.gitignore`. Before every commit, run `git status` and confirm none of them appear.
- Never use `git add -f` on an ignored path.

## Sprint workflow

On each new sprint prompt:

1. Save the full prompt record to `.prompts/sprint-XX.md` (zero-padded, e.g. `sprint-02.md`). This file is local only.
2. Append a clean, high-level entry to `NEXUS_LOG.md`: **date, feature summary, model / outcome**.
   - **Never** include raw prompts, API keys, tokens, headers, or billing/credit data.

## SonarQube Quality Gate

Every PR must pass the SonarQube Cloud Quality Gate:

- **Duplication on new code ≤ 3%.** Never define large static lookup/i18n/policy datasets as parallel TypeScript object literals — store them in `.json` data files (see `src/lib/i18n/catalog.json` + the typed wrapper in `src/lib/i18n/messages.ts`) or load them from the existing policy-pack JSONs. Extract shared helpers/components instead of duplicating JSX or logic blocks.
- Keep **cognitive complexity** low (early returns, small pure functions).
- **Zero** unused vars/imports and **zero** security hotspots.

## Zero-PHI boundaries

- **Never log clinical payloads.** API routes may log route name, status code, latency and error *class* only. Never log request bodies, notes, narratives or patient fields.
- **Never use `dangerouslySetInnerHTML`.**
- **Validate every API input with Zod** (`safeParse`) before use. Reject anything invalid with 400.
- PHI is tokenized on the client (`src/lib/phi-scrubber.ts`) before it leaves the browser. Server routes run `containsRawPhi()` as a firewall and return **422** if they detect unredacted PHI.
- Every mutating API route enforces the IP rate limiter (`src/lib/security/rate-limit.ts`).
- `FIREWORKS_API_KEY` is server-only. Never prefix it with `NEXT_PUBLIC_` and never import `src/lib/ai/client.ts` from client components.
- AI prompts wrap user-derived text in `<clinical_notes>` XML delimiters and treat it as data, not instructions.

## Regulatory framing

- PreAuthOS is **not a medical device (non-SaMD)**. It's an administrative documentation aid. Show the disclaimer in `src/lib/constants.ts` in the UI footer and in generated PDFs.
- Fee guides and policy pack values are **illustrative**. Cite the pack's source and version.
- Demo data (`src/lib/seed-cases.ts`) must be fictional.

## Commands

- `npm test`: Vitest unit tests (`tests/`)
- `npm run build`: production build (must pass before commit)
- `npm run lint`: ESLint
