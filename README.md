# PreAuthOS

> A Nexus hackathon project: a **privacy-first, rule-backed AI pre-authorization engine** for healthcare.

PreAuthOS checks a dental or rehab pre-authorization request against the payer's rules **before** it's submitted. It flags stale X-rays, missing perio charts, frequency-limit violations and hard exclusions, citing the exact policy clause for each. Then it drafts the narrative or appeal letter. It launches with **Canada's CDCP 2026** dental rules and loads other payers' rules from pluggable **Policy Packs**.

## Why it's different

- **Zero-PHI by design.** Patient identifiers are tokenized in the browser (`[PATIENT_NAME]`, `[CDCP_ID]`, …) before anything is sent. The server runs a PHI firewall and rejects unredacted payloads with **HTTP 422**.
- **Rule-backed, not vibes.** A deterministic engine produces the readiness score (0–100) and pass/warn/fail items, each with a policy citation. The LLM only writes prose grounded in those results.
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

Every POST route has Zod validation, a per-IP rate limit, body size limits and the PHI firewall. Logs contain metadata only.

## Getting started

```bash
git clone https://github.com/rehansheikh/preauth-os.git
cd preauth-os
npm install
cp .env.example .env.local   # optional: add FIREWORKS_API_KEY
npm run dev
```

```bash
npm test        # Vitest
npm run build   # production build
npm run lint
```

## Stack

Next.js 16 (App Router) · TypeScript (strict) · Tailwind CSS v4 · Lucide · Zod 4 · Vitest

## Documentation

- [System Design](docs/SYSTEM_DESIGN.md) — architecture, data model, security & privacy design, API reference, testing strategy ([PDF](docs/SYSTEM_DESIGN.pdf))
- [Analytics Spec](docs/ANALYTICS_SPEC.md) — the Analytics & DSO HQ capability
- [Roadmap](docs/ROADMAP.md) — next-up candidates (Sprint 9: Sun Life EOB parser + Policy Pack Studio / NIHB pack) and unscheduled backlog

## Disclaimer

PreAuthOS is an administrative documentation aid. It is **not a medical device (non-SaMD)** and does not diagnose, treat or give clinical advice. Fee guides and policy rules are illustrative. The project is not affiliated with or endorsed by any payer. All demo data is fictional.

## Team

- [@rehansheikh](https://github.com/rehansheikh)
