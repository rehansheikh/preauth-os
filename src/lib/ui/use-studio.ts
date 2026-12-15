"use client";

import { useCallback, useMemo, useState } from "react";
import { evaluateCase } from "@/rules/engine";
import { DEFAULT_PACK_ID, getPack, listPacks } from "@/rules/packs";
import type { CaseInput, EvidenceKind, PolicyPack } from "@/rules/schema";
import { CaseInputSchema } from "@/rules/schema";
import { SEED_CASES, type SeedCase } from "@/lib/seed-cases";
import { scrubPhi } from "@/lib/phi-scrubber";
import { composePatientBlock, EMPTY_PATIENT, type PatientFields } from "@/lib/ui/patient-block";

export type StudioRole = "dentist" | "front-desk" | "dso-hq";

export interface HistoryEntry {
  code: string;
  site: string;
  monthsAgo: number;
  quantity: number;
}

export interface StudioState {
  packId: string;
  patientAge: number;
  copayTierId: string;
  procedureCode: string;
  site: string;
  quantity: number;
  evidenceAges: Partial<Record<EvidenceKind, number | null>>;
  history: HistoryEntry[];
  existingRestorations: { site: string; ageMonths: number }[];
  missingTeeth: string[];
  notes: string;
}

function emptyEvidenceAges(pack: PolicyPack): Partial<Record<EvidenceKind, number | null>> {
  return Object.fromEntries(pack.evidenceGates.map((g) => [g.kind, null]));
}

function initialStudioState(pack: PolicyPack): StudioState {
  return {
    packId: pack.id,
    patientAge: 45,
    copayTierId: pack.copayTiers[0]?.id ?? "",
    procedureCode: pack.procedures[0]?.code ?? "",
    site: "",
    quantity: 1,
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

function stateFromSeed(pack: PolicyPack, seed: SeedCase): StudioState {
  const input = CaseInputSchema.parse(seed.input);
  const first = input.procedures[0];
  return {
    packId: pack.id,
    patientAge: input.patientAge,
    copayTierId: input.copayTierId ?? pack.copayTiers[0]?.id ?? "",
    procedureCode: first?.code ?? pack.procedures[0]?.code ?? "",
    site: first?.site ?? "",
    quantity: first?.quantity ?? 1,
    evidenceAges: evidenceAgesFromInput(pack, input),
    history: input.history.map((h) => ({ code: h.code, site: h.site ?? "", monthsAgo: h.monthsAgo, quantity: h.quantity })),
    existingRestorations: input.existingRestorations.map((r) => ({ ...r })),
    missingTeeth: [],
    notes: seed.rawNotes,
  };
}

export interface Studio {
  state: StudioState;
  patient: PatientFields;
  role: StudioRole;
  pack: PolicyPack;
  packOptions: { id: string; name: string; version: string; codeSystem: string }[];
  /** Engine input, rebuilt live from the studio state. */
  caseInput: CaseInput;
  /** Deterministic evaluation of caseInput against the active pack. */
  evaluation: ReturnType<typeof evaluateCase>;
  /** Raw (PHI-containing) composed text: patient block + notes. */
  rawText: string;
  /** Client-side scrub result for rawText (vault never leaves the browser). */
  scrubbed: ReturnType<typeof scrubPhi>;
  seedCases: typeof SEED_CASES;
  patch: (p: Partial<StudioState>) => void;
  setPatient: (p: Partial<PatientFields>) => void;
  setRole: (r: StudioRole) => void;
  setPack: (packId: string) => void;
  setEvidenceAge: (kind: EvidenceKind, age: number | null) => void;
  reset: () => void;
  loadSeed: (seedId: string) => void;
}

export function useStudio(initialPackId = DEFAULT_PACK_ID): Studio {
  const initialPack = getPack(initialPackId) ?? getPack(DEFAULT_PACK_ID) as PolicyPack;
  const [state, setState] = useState<StudioState>(() => initialStudioState(initialPack));
  const [patient, setPatientState] = useState<PatientFields>(EMPTY_PATIENT);
  const [role, setRole] = useState<StudioRole>("dentist");

  const pack = getPack(state.packId) ?? initialPack;

  const patch = useCallback((p: Partial<StudioState>) => setState((s) => ({ ...s, ...p })), []);
  const setPatient = useCallback(
    (p: Partial<PatientFields>) => setPatientState((prev) => ({ ...prev, ...p })),
    [],
  );

  const setPack = useCallback((packId: string) => {
    const next = getPack(packId);
    if (!next) return;
    setState((s) => ({
      ...initialStudioState(next),
      // Keep the same (fictional) patient and notes across payer switches.
      notes: s.notes,
    }));
  }, []);

  const setEvidenceAge = useCallback(
    (kind: EvidenceKind, age: number | null) =>
      setState((s) => ({ ...s, evidenceAges: { ...s.evidenceAges, [kind]: age } })),
    [],
  );

  const reset = useCallback(() => {
    setState(initialStudioState(pack));
    setPatientState(EMPTY_PATIENT);
  }, [pack]);

  const loadSeed = useCallback(
    (seedId: string) => {
      const seed = SEED_CASES.find((c) => c.id === seedId);
      const seedPack = seed ? getPack(seed.input.packId) : undefined;
      if (!seed || !seedPack) return;
      setState(stateFromSeed(seedPack, seed));
      setPatientState(seed.patient);
    },
    [],
  );

  const caseInput = useMemo<CaseInput>(() => {
    const evidence = Object.entries(state.evidenceAges).flatMap(([kind, age]) =>
      typeof age === "number" && age >= 0 ? [{ kind: kind as EvidenceKind, ageMonths: age }] : [],
    );
    const procedure = {
      code: state.procedureCode,
      site: state.site || undefined,
      quantity: state.quantity,
    };
    const history = state.history
      .filter((h) => h.site)
      .map((h) => ({ code: h.code, site: h.site, monthsAgo: h.monthsAgo, quantity: h.quantity }));
    // Crown history implies an existing restoration of the same age.
    const crownCodes = new Set(["27201", "27211", "D2740"]);
    const derived = state.history
      .filter((h) => crownCodes.has(h.code) && h.site)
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
      procedures: [procedure],
      evidence,
      history,
      existingRestorations,
    };
  }, [state, pack.id]);

  const evaluation = useMemo(() => evaluateCase(pack, caseInput), [pack, caseInput]);

  const rawText = useMemo(() => {
    const block = composePatientBlock(patient);
    return [block, state.notes.trim()].filter(Boolean).join("\n");
  }, [patient, state.notes]);

  const scrubbed = useMemo(() => scrubPhi(rawText, { knownNames: patient.name ? [patient.name] : [] }), [rawText, patient.name]);

  const packOptions = useMemo(
    () =>
      listPacks().map((p) => ({
        id: p.id,
        name: p.name,
        version: p.version,
        codeSystem: p.codeSystem,
      })),
    [],
  );

  return {
    state,
    patient,
    role,
    pack,
    packOptions,
    caseInput,
    evaluation,
    rawText,
    scrubbed,
    seedCases: SEED_CASES,
    patch,
    setPatient,
    setRole,
    setPack,
    setEvidenceAge,
    reset,
    loadSeed,
  };
}
