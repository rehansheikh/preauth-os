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
