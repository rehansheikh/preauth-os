import { rawPhiTypes } from "@/lib/phi-scrubber";

export interface PatientFields {
  name: string;
  dob: string;
  memberId: string;
  phone: string;
  postal: string;
}

export const EMPTY_PATIENT: PatientFields = {
  name: "",
  dob: "",
  memberId: "",
  phone: "",
  postal: "",
};

/**
 * Composes the labeled patient identifier block the client-side scrubber
 * redacts. This is demo/UX glue: the scrubber itself is pattern-based and
 * does not depend on these labels except for name/DOB.
 */
export function composePatientBlock(p: PatientFields): string {
  return [
    p.name && `Patient: ${p.name}`,
    p.dob && `DOB: ${p.dob}`,
    p.memberId && `CDCP ID: ${p.memberId}`,
    p.phone && `Phone: ${p.phone}`,
    p.postal && `Postal code: ${p.postal}`,
  ]
    .filter(Boolean)
    .join(", ");
}

export function hasPatientFields(p: PatientFields): boolean {
  return Object.values(p).some((v) => v.trim() !== "");
}

/**
 * True when the text already carries the patient's core identifiers (name +
 * member ID). Used to avoid prepending a duplicate identifier header when a
 * seed's clinical notes already begin with one.
 */
export function patientIdentifiersPresent(text: string): boolean {
  const types = rawPhiTypes(text);
  return types.includes("PATIENT_NAME") && types.includes("CDCP_ID");
}

/**
 * Composes the raw (PHI-containing) text for the Privacy Shield: the labeled
 * identifier block plus the notes — unless the notes already contain the
 * identifiers (seed scenarios), in which case the notes stand alone so the
 * header line is never duplicated. Inline mentions like "Mr. Avery" inside
 * the prose are preserved either way.
 */
export function composeRawText(p: PatientFields, notes: string): string {
  const block = composePatientBlock(p);
  const trimmed = notes.trim();
  if (block === "" || patientIdentifiersPresent(trimmed)) {
    return trimmed;
  }
  return trimmed === "" ? block : `${block}\n${trimmed}`;
}
