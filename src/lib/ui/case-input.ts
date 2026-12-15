import { CaseInputSchema, type CaseInput, type EvidenceKind, type PolicyPack } from "@/rules/schema";
import type { SeedCase } from "@/lib/seed-cases";

/**
 * Pure studio-state ↔ engine-input mapping. Extracted from the React hook so
 * the multi-procedure and site-less-history behavior is unit-testable.
 */

export interface HistoryEntry {
  code: string;
  site: string;
  monthsAgo: number;
  quantity: number;
}

/** A secondary procedure line linked to the primary (e.g. core + crown). */
export interface LinkedProcedure {
  code: string;
  site: string;
  quantity: number;
  enabled: boolean;
}

export interface StudioState {
  packId: string;
  patientAge: number;
  copayTierId: string;
  /** Primary procedure — the one the dropdown edits. */
  procedureCode: string;
  site: string;
  quantity: number;
  linkedProcedures: LinkedProcedure[];
  evidenceAges: Partial<Record<EvidenceKind, number | null>>;
  history: HistoryEntry[];
  existingRestorations: { site: string; ageMonths: number }[];
  missingTeeth: string[];
  notes: string;
}

/** Crown codes across code systems (for odontogram marks & derived restorations). */
export const CROWN_CODES = new Set(["27201", "27211", "D2740"]);

function emptyEvidenceAges(pack: PolicyPack): Partial<Record<EvidenceKind, number | null>> {
  return Object.fromEntries(pack.evidenceGates.map((g) => [g.kind, null]));
}

export function initialStudioState(pack: PolicyPack): StudioState {
  return {
    packId: pack.id,
    patientAge: 45,
    copayTierId: pack.copayTiers[0]?.id ?? "",
    procedureCode: pack.procedures[0]?.code ?? "",
    site: "",
    quantity: 1,
    linkedProcedures: [],
    evidenceAges: emptyEvidenceAges(pack),
    history: [],
    existingRestorations: [],
    missingTeeth: [],
    notes: "",
  };
}

function evidenceAgesFromInput(pack: PolicyPack, input: CaseInput): Partial<Record<EvidenceKind, number | null>> {
  const ages = emptyEvidenceAges(pack);
  for (const e of input.evidence) {
    const current = ages[e.kind];
    if (current == null || e.ageMonths < current) ages[e.kind] = e.ageMonths;
  }
  return ages;
}

/**
 * Loads a studio state from an engine input + notes: procedures[0] becomes
 * the primary line, the rest become linked (enabled) procedure lines so
 * multi-procedure cases like demo-crown-46 (core + crown) evaluate in full.
 */
export function stateFromInput(pack: PolicyPack, input: CaseInput, notes: string): StudioState {
  const [primary, ...rest] = input.procedures;
  return {
    packId: pack.id,
    patientAge: input.patientAge,
    copayTierId: input.copayTierId ?? pack.copayTiers[0]?.id ?? "",
    procedureCode: primary?.code ?? pack.procedures[0]?.code ?? "",
    site: primary?.site ?? "",
    quantity: primary?.quantity ?? 1,
    linkedProcedures: rest.map((p) => ({
      code: p.code,
      site: p.site ?? "",
      quantity: p.quantity,
      enabled: true,
    })),
    evidenceAges: evidenceAgesFromInput(pack, input),
    history: input.history.map((h) => ({
      code: h.code,
      site: h.site ?? "",
      monthsAgo: h.monthsAgo,
      quantity: h.quantity,
    })),
    existingRestorations: input.existingRestorations.map((r) => ({ ...r })),
    missingTeeth: [],
    notes,
  };
}

export function stateFromSeed(pack: PolicyPack, seed: SeedCase): StudioState {
  return stateFromInput(pack, CaseInputSchema.parse(seed.input), seed.rawNotes);
}

/** Builds the engine input from studio state. Pure and deterministic. */
export function buildCaseInput(state: StudioState, pack: PolicyPack): CaseInput {
  const evidence = Object.entries(state.evidenceAges).flatMap(([kind, age]) =>
    typeof age === "number" && age >= 0 ? [{ kind: kind as EvidenceKind, ageMonths: age }] : [],
  );

  const procedures = [
    { code: state.procedureCode, site: state.site || undefined, quantity: state.quantity },
    ...state.linkedProcedures
      .filter((l) => l.enabled)
      .map((l) => ({ code: l.code, site: l.site || undefined, quantity: l.quantity })),
  ];

  // Site-less history entries (e.g. scaling 43424 with no tooth) must be
  // preserved: they still count toward unit thresholds.
  const history = state.history.map((h) => ({
    code: h.code,
    site: h.site || undefined,
    monthsAgo: h.monthsAgo,
    quantity: h.quantity,
  }));

  // Crown history implies an existing restoration of the same age on the site.
  const derived = state.history
    .filter((h) => CROWN_CODES.has(h.code) && h.site)
    .map((h) => ({ site: h.site, ageMonths: h.monthsAgo }));
  const seen = new Set<string>();
  const existingRestorations = [...state.existingRestorations, ...derived].filter((r) => {
    if (seen.has(r.site)) return false;
    seen.add(r.site);
    return true;
  });

  return {
    packId: pack.id,
    patientAge: state.patientAge,
    copayTierId: state.copayTierId || undefined,
    procedures,
    evidence,
    history,
    existingRestorations,
  };
}
