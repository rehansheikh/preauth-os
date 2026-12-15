/**
 * OCF-18 body regions / treatment blocks for the HCAI rehab pack. Codes must
 * satisfy the engine's site schema (`^[A-Za-z0-9-]{1,12}$`).
 */
export interface BodyRegion {
  code: string;
  label: string;
}

export const BODY_REGIONS: readonly BodyRegion[] = [
  { code: "CERVICAL", label: "Cervical spine / neck" },
  { code: "THORACIC", label: "Thoracic spine / mid-back" },
  { code: "LUMBAR", label: "Lumbar spine / low back" },
  { code: "SHOULDER", label: "Shoulder" },
  { code: "ELBOW", label: "Elbow" },
  { code: "WRIST", label: "Wrist / hand" },
  { code: "HIP", label: "Hip" },
  { code: "KNEE", label: "Knee" },
  { code: "ANKLE", label: "Ankle / foot" },
  { code: "TMD", label: "Temporomandibular (TMJ)" },
  { code: "HEAD", label: "Head / concussion" },
  { code: "WHOLE", label: "Whole body / multifocal" },
];

export function bodyRegionLabel(code: string): string {
  return BODY_REGIONS.find((r) => r.code === code)?.label ?? code;
}
