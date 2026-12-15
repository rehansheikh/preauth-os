/**
 * Canadian FDI odontogram model: the 32 permanent teeth, their quadrant /
 * position names and derived visual status. Pure data + functions so the
 * statuses are unit-testable independently of the SVG.
 */

export type ToothStatus =
  | "selected"
  | "prior-crown"
  | "implant"
  | "missing"
  | "healthy";

interface ToothMeta {
  number: number;
  /** FDI quadrant: 1 upper right, 2 upper left, 3 lower left, 4 lower right. */
  quadrant: 1 | 2 | 3 | 4;
  /** Position within the quadrant: 1 central incisor … 8 third molar. */
  position: number;
}

const QUADRANT_NAMES: Record<ToothMeta["quadrant"], string> = {
  1: "Upper Right",
  2: "Upper Left",
  3: "Lower Left",
  4: "Lower Right",
};

const POSITION_NAMES: Record<number, string> = {
  1: "Central Incisor",
  2: "Lateral Incisor",
  3: "Canine",
  4: "1st Premolar",
  5: "2nd Premolar",
  6: "1st Molar",
  7: "2nd Molar",
  8: "3rd Molar",
};

export interface Tooth extends ToothMeta {
  id: string;
  /** Human-readable name, e.g. "Lower Right 1st Molar". */
  name: string;
  /** Accessible label, e.g. "Tooth 46 — Lower Right 1st Molar". */
  label: string;
  /** Order on screen (viewer's left → right, upper then lower arch). */
  displayOrder: number;
}

function buildTooth(number: number, displayOrder: number): Tooth {
  const quadrant = Math.floor(number / 10) as ToothMeta["quadrant"];
  const position = number % 10;
  const name = `${QUADRANT_NAMES[quadrant]} ${POSITION_NAMES[position]}`;
  return { id: String(number), number, quadrant, position, name, label: `Tooth ${number} — ${name}`, displayOrder };
}

/**
 * All 32 permanent teeth in charting order (viewer's perspective, so the
 * patient's right appears on the left), upper arch then lower arch:
 * 18–11, 21–28, 48–41, 31–38.
 */
export const FDI_TEETH: readonly Tooth[] = [
  ...Array.from({ length: 8 }, (_, i) => buildTooth(18 - i, i)), // 18..11
  ...Array.from({ length: 8 }, (_, i) => buildTooth(21 + i, 8 + i)), // 21..28
  ...Array.from({ length: 8 }, (_, i) => buildTooth(48 - i, 16 + i)), // 48..41
  ...Array.from({ length: 8 }, (_, i) => buildTooth(31 + i, 24 + i)), // 31..38
];

export function toothByNumber(n: number | string): Tooth | undefined {
  return FDI_TEETH.find((t) => t.number === Number(n));
}

export interface OdontogramInputs {
  /** Currently selected site (tooth number as string). */
  selectedSite?: string;
  /** Crown history entries: site + months since placement. */
  crownHistory: { site: string; monthsAgo: number }[];
  /** Sites with implant hardware / implant crowns. */
  implantSites: string[];
  /** Sites marked missing. */
  missingTeeth: string[];
}

/**
 * Resolves the visual status of a tooth. Priority (most salient first):
 * selected → missing → implant → prior crown (< 8 yrs) → healthy.
 * A crown placed 8+ years ago no longer counts as "recent" for the CDCP
 * 8-year replacement window, so it renders as healthy.
 */
export function toothStatus(tooth: Tooth, inputs: OdontogramInputs): ToothStatus {
  if (inputs.selectedSite === tooth.id) return "selected";
  if (inputs.missingTeeth.includes(tooth.id)) return "missing";
  if (inputs.implantSites.includes(tooth.id)) return "implant";
  const crown = inputs.crownHistory.find((c) => c.site === tooth.id);
  if (crown && crown.monthsAgo < 96) return "prior-crown";
  return "healthy";
}

export const TOOTH_STATUS_LEGEND: { status: ToothStatus; label: string }[] = [
  { status: "selected", label: "Selected tooth" },
  { status: "prior-crown", label: "Prior crown (< 8 yrs)" },
  { status: "implant", label: "Implant (excluded, e.g. N05)" },
  { status: "missing", label: "Missing tooth" },
  { status: "healthy", label: "Healthy tooth" },
];

/** Crown and implant codes per code system, used by odontogram marking modes. */
export function crownCodeFor(codeSystem: "CDA" | "CDT" | "HCAI"): string | undefined {
  return codeSystem === "CDA" ? "27201" : codeSystem === "CDT" ? "D2740" : undefined;
}

export function implantCodeFor(
  codeSystem: "CDA" | "CDT" | "HCAI",
  exclusionCodes: string[],
): string | undefined {
  if (codeSystem === "HCAI") return undefined;
  return exclusionCodes[0];
}
