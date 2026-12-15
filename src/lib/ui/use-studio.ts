"use client";

import { useCallback, useMemo, useState } from "react";
import { evaluateCase } from "@/rules/engine";
import { DEFAULT_PACK_ID, getPack, listPacks } from "@/rules/packs";
import type { CaseInput, EvidenceKind, PolicyPack } from "@/rules/schema";
import { SEED_CASES, type SeedCase } from "@/lib/seed-cases";
import { scrubPhi } from "@/lib/phi-scrubber";
import { composeRawText, EMPTY_PATIENT, type PatientFields } from "@/lib/ui/patient-block";
import { type Attachment } from "@/lib/image-sanitizer";
import {
  buildCaseInput,
  initialStudioState,
  stateFromInput,
  stateFromSeed,
  type StudioState,
} from "@/lib/ui/case-input";
import type { StoredCase } from "@/lib/storage/adapter";

export type StudioRole = "dentist" | "front-desk" | "dso-hq";

export interface Studio {
  state: StudioState;
  patient: PatientFields;
  role: StudioRole;
  pack: PolicyPack;
  packOptions: { id: string; name: string; version: string; codeSystem: string }[];
  /**
   * Increments whenever the case is replaced (demo scenario, pack switch,
   * reset). Keying derived UI on it remounts that UI with fresh state.
   */
  caseKey: number;
  /** Engine input, rebuilt live from the studio state. */
  caseInput: CaseInput;
  /** Deterministic evaluation of caseInput against the active pack. */
  evaluation: ReturnType<typeof evaluateCase>;
  /** Raw (PHI-containing) composed text: patient block + notes (deduped). */
  rawText: string;
  /** Client-side scrub result for rawText (vault never leaves the browser). */
  scrubbed: ReturnType<typeof scrubPhi>;
  /** Sanitized clinical attachments (browser state, cleared on case switch). */
  attachments: Attachment[];
  /** Appeal metadata from the loaded seed (denial reason/code, decision date), if any. */
  activeSeedAppeal: NonNullable<SeedCase["appeal"]> | null;
  seedCases: typeof SEED_CASES;
  patch: (p: Partial<StudioState>) => void;
  setAttachments: (next: Attachment[]) => void;
  setPatient: (p: Partial<PatientFields>) => void;
  setRole: (r: StudioRole) => void;
  setPack: (packId: string) => void;
  setEvidenceAge: (kind: EvidenceKind, age: number | null) => void;
  reset: () => void;
  loadSeed: (seedId: string) => void;
  /** Loads a de-identified case from the pipeline tracker into the studio. */
  loadStoredCase: (record: StoredCase) => void;
}

function seedPackFor(seed: SeedCase): PolicyPack | undefined {
  return getPack(seed.input.packId);
}

export function useStudio(initialPackId = DEFAULT_PACK_ID): Studio {
  const initialPack = (getPack(initialPackId) ?? getPack(DEFAULT_PACK_ID)) as PolicyPack;
  const [state, setState] = useState<StudioState>(() => initialStudioState(initialPack));
  const [patient, setPatientState] = useState<PatientFields>(EMPTY_PATIENT);
  const [role, setRole] = useState<StudioRole>("dentist");
  const [caseKey, setCaseKey] = useState(0);
  const [attachments, setAttachmentsState] = useState<Attachment[]>([]);
  const [activeAppeal, setActiveAppeal] = useState<NonNullable<SeedCase["appeal"]> | null>(null);

  const setAttachments = useCallback((next: Attachment[]) => setAttachmentsState(next), []);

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
    setCaseKey((k) => k + 1);
    setAttachmentsState([]);
    setActiveAppeal(null);
  }, []);

  const setEvidenceAge = useCallback(
    (kind: EvidenceKind, age: number | null) =>
      setState((s) => ({ ...s, evidenceAges: { ...s.evidenceAges, [kind]: age } })),
    [],
  );

  const reset = useCallback(() => {
    setState(initialStudioState(pack));
    setPatientState(EMPTY_PATIENT);
    setCaseKey((k) => k + 1);
    setAttachmentsState([]);
    setActiveAppeal(null);
  }, [pack]);

  const loadSeed = useCallback((seedId: string) => {
    const seed = SEED_CASES.find((c) => c.id === seedId);
    const seedPack = seed ? seedPackFor(seed) : undefined;
    if (!seed || !seedPack) return;
    setState(stateFromSeed(seedPack, seed));
    setPatientState(seed.patient);
    setCaseKey((k) => k + 1);
    setAttachmentsState([]);
    setActiveAppeal(seed.appeal ?? null);
  }, []);

  const loadStoredCase = useCallback((record: StoredCase) => {
    const recordPack = getPack(record.input.packId);
    if (!recordPack) return;
    setState(stateFromInput(recordPack, record.input, record.notes));
    setPatientState(EMPTY_PATIENT);
    setCaseKey((k) => k + 1);
    setAttachmentsState([]);
    setActiveAppeal(
      record.status === "denied" && record.decisionDate
        ? {
            denialReason: "Tracked denial from the pipeline.",
            denialCode: record.denialCode,
            decisionDate: record.decisionDate,
          }
        : null,
    );
  }, []);

  const caseInput = useMemo(() => buildCaseInput(state, pack), [state, pack]);

  const evaluation = useMemo(() => evaluateCase(pack, caseInput), [pack, caseInput]);

  const rawText = useMemo(() => composeRawText(patient, state.notes), [patient, state.notes]);

  const scrubbed = useMemo(
    () => scrubPhi(rawText, { knownNames: patient.name ? [patient.name] : [] }),
    [rawText, patient.name],
  );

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
    caseKey,
    caseInput,
    evaluation,
    rawText,
    scrubbed,
    attachments,
    activeSeedAppeal: activeAppeal,
    seedCases: SEED_CASES,
    patch,
    setAttachments,
    setPatient,
    setRole,
    setPack,
    setEvidenceAge,
    reset,
    loadSeed,
    loadStoredCase,
  };
}
