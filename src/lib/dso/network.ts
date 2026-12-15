/**
 * Fictional 15-clinic Canadian DSO benchmark dataset — illustrative demo
 * numbers only, not real clinic or patient data. Pure filters/aggregations
 * so the dashboard view stays testable.
 */

export type DsoProvince = "ON" | "BC" | "AB" | "QC";
export type DsoPms = "Dentrix" | "ABELdent" | "Cleardent";

export interface Clinic {
  id: string;
  name: string;
  province: DsoProvince;
  pms: DsoPms;
  monthlyPreAuths: number;
  readinessScore: number;
  /** First-pass approval % before / after adopting PreAuthOS lint. */
  firstPassBefore: number;
  firstPassAfter: number;
  topDenialCode: string;
  revenueAtRiskCad: number;
  productionProtectedCad: number;
  appealDeadlines: number;
  staffHoursSavedPerWeek: number;
}

export const DSO_CLINICS: readonly Clinic[] = [
  { id: "c01", name: "Aurora Dental Centre", province: "ON", pms: "Dentrix", monthlyPreAuths: 52, readinessScore: 93, firstPassBefore: 54, firstPassAfter: 91, topDenialCode: "RAD-MISS", revenueAtRiskCad: 18400, productionProtectedCad: 68200, appealDeadlines: 2, staffHoursSavedPerWeek: 9 },
  { id: "c02", name: "Northgate Family Dental", province: "ON", pms: "ABELdent", monthlyPreAuths: 38, readinessScore: 88, firstPassBefore: 47, firstPassAfter: 85, topDenialCode: "PERIO-MISS", revenueAtRiskCad: 12900, productionProtectedCad: 47300, appealDeadlines: 1, staffHoursSavedPerWeek: 7 },
  { id: "c03", name: "Cedar Ridge Dental", province: "ON", pms: "Cleardent", monthlyPreAuths: 44, readinessScore: 90, firstPassBefore: 51, firstPassAfter: 88, topDenialCode: "RAD-STALE", revenueAtRiskCad: 14100, productionProtectedCad: 51900, appealDeadlines: 2, staffHoursSavedPerWeek: 8 },
  { id: "c04", name: "Bayview Smiles Group", province: "ON", pms: "Dentrix", monthlyPreAuths: 61, readinessScore: 91, firstPassBefore: 56, firstPassAfter: 92, topDenialCode: "N05", revenueAtRiskCad: 21700, productionProtectedCad: 79400, appealDeadlines: 3, staffHoursSavedPerWeek: 11 },
  { id: "c05", name: "Maple Grove Dental Group", province: "ON", pms: "ABELdent", monthlyPreAuths: 29, readinessScore: 84, firstPassBefore: 44, firstPassAfter: 81, topDenialCode: "FREQ-CAP", revenueAtRiskCad: 9600, productionProtectedCad: 33800, appealDeadlines: 0, staffHoursSavedPerWeek: 5 },
  { id: "c06", name: "Riverside Dental Studio", province: "ON", pms: "Cleardent", monthlyPreAuths: 33, readinessScore: 86, firstPassBefore: 46, firstPassAfter: 83, topDenialCode: "RAD-MISS", revenueAtRiskCad: 10800, productionProtectedCad: 38200, appealDeadlines: 1, staffHoursSavedPerWeek: 6 },
  { id: "c07", name: "Pacific View Dental", province: "BC", pms: "Dentrix", monthlyPreAuths: 41, readinessScore: 89, firstPassBefore: 50, firstPassAfter: 87, topDenialCode: "RAD-STALE", revenueAtRiskCad: 13500, productionProtectedCad: 49700, appealDeadlines: 2, staffHoursSavedPerWeek: 8 },
  { id: "c08", name: "Cascade Family Dental", province: "BC", pms: "Cleardent", monthlyPreAuths: 26, readinessScore: 85, firstPassBefore: 43, firstPassAfter: 82, topDenialCode: "PERIO-MISS", revenueAtRiskCad: 8700, productionProtectedCad: 30500, appealDeadlines: 0, staffHoursSavedPerWeek: 5 },
  { id: "c09", name: "Harbour Point Dental", province: "BC", pms: "ABELdent", monthlyPreAuths: 35, readinessScore: 87, firstPassBefore: 48, firstPassAfter: 86, topDenialCode: "N05", revenueAtRiskCad: 11600, productionProtectedCad: 42100, appealDeadlines: 1, staffHoursSavedPerWeek: 6 },
  { id: "c10", name: "Foothills Dental Centre", province: "AB", pms: "Dentrix", monthlyPreAuths: 47, readinessScore: 92, firstPassBefore: 53, firstPassAfter: 90, topDenialCode: "FREQ-CAP", revenueAtRiskCad: 15900, productionProtectedCad: 58600, appealDeadlines: 2, staffHoursSavedPerWeek: 9 },
  { id: "c11", name: "Prairie Rose Dental", province: "AB", pms: "Cleardent", monthlyPreAuths: 22, readinessScore: 83, firstPassBefore: 42, firstPassAfter: 80, topDenialCode: "RAD-MISS", revenueAtRiskCad: 7300, productionProtectedCad: 25900, appealDeadlines: 0, staffHoursSavedPerWeek: 4 },
  { id: "c12", name: "Bow Valley Dental Group", province: "AB", pms: "ABELdent", monthlyPreAuths: 31, readinessScore: 86, firstPassBefore: 45, firstPassAfter: 84, topDenialCode: "RAD-STALE", revenueAtRiskCad: 10200, productionProtectedCad: 36400, appealDeadlines: 1, staffHoursSavedPerWeek: 6 },
  { id: "c13", name: "Verger Dentaire Saint-Laurent", province: "QC", pms: "Dentrix", monthlyPreAuths: 39, readinessScore: 88, firstPassBefore: 49, firstPassAfter: 87, topDenialCode: "PERIO-MISS", revenueAtRiskCad: 12700, productionProtectedCad: 46800, appealDeadlines: 1, staffHoursSavedPerWeek: 7 },
  { id: "c14", name: "Clinique Dentaire Rive-Sud", province: "QC", pms: "ABELdent", monthlyPreAuths: 28, readinessScore: 85, firstPassBefore: 44, firstPassAfter: 82, topDenialCode: "N05", revenueAtRiskCad: 9300, productionProtectedCad: 32700, appealDeadlines: 1, staffHoursSavedPerWeek: 5 },
  { id: "c15", name: "Boreal Dental Clinique", province: "QC", pms: "Cleardent", monthlyPreAuths: 24, readinessScore: 84, firstPassBefore: 41, firstPassAfter: 79, topDenialCode: "RAD-MISS", revenueAtRiskCad: 8000, productionProtectedCad: 28100, appealDeadlines: 0, staffHoursSavedPerWeek: 4 },
];

export type ProvinceFilter = DsoProvince | "ALL";
export type PmsFilter = DsoPms | "ALL";

export interface DsoFilter {
  province: ProvinceFilter;
  pms: PmsFilter;
}

export function filterClinics(
  clinics: readonly Clinic[],
  filter: DsoFilter,
): Clinic[] {
  return clinics.filter(
    (c) =>
      (filter.province === "ALL" || c.province === filter.province) &&
      (filter.pms === "ALL" || c.pms === filter.pms),
  );
}

export type SortKey = keyof Pick<
  Clinic,
  "name" | "province" | "pms" | "monthlyPreAuths" | "readinessScore" | "firstPassAfter" | "topDenialCode" | "revenueAtRiskCad"
>;
export type SortDir = "asc" | "desc";

export function sortClinics(clinics: readonly Clinic[], key: SortKey, dir: SortDir): Clinic[] {
  const factor = dir === "asc" ? 1 : -1;
  return [...clinics].sort((a, b) => {
    const av = a[key];
    const bv = b[key];
    if (typeof av === "number" && typeof bv === "number") return (av - bv) * factor;
    return String(av).localeCompare(String(bv)) * factor;
  });
}

export interface DsoKpis {
  /** Pre-Auth-volume-weighted first-pass approval %, before → after. */
  firstPassBefore: number;
  firstPassAfter: number;
  productionProtectedCad: number;
  appealDeadlines: number;
  staffHoursSavedPerWeek: number;
  clinicCount: number;
}

export function dsoKpis(clinics: readonly Clinic[]): DsoKpis {
  const volume = clinics.reduce((s, c) => s + c.monthlyPreAuths, 0);
  const weighted = (pick: (c: Clinic) => number) =>
    volume === 0
      ? 0
      : Math.round(clinics.reduce((s, c) => s + pick(c) * c.monthlyPreAuths, 0) / volume);
  return {
    firstPassBefore: weighted((c) => c.firstPassBefore),
    firstPassAfter: weighted((c) => c.firstPassAfter),
    productionProtectedCad: clinics.reduce((s, c) => s + c.productionProtectedCad, 0),
    appealDeadlines: clinics.reduce((s, c) => s + c.appealDeadlines, 0),
    staffHoursSavedPerWeek: clinics.reduce((s, c) => s + c.staffHoursSavedPerWeek, 0),
    clinicCount: clinics.length,
  };
}

/** Top denial drivers across the (fictional) network, with counts. */
export const DENIAL_DRIVERS: readonly { code: string; label: string; count: number }[] = [
  { code: "RAD-MISS", label: "Missing pre-op radiograph", count: 118 },
  { code: "RAD-STALE", label: "Stale >12 mo X-ray", count: 84 },
  { code: "PERIO-MISS", label: "Missing 6-pt perio chart", count: 67 },
  { code: "N05", label: "N05 non-covered implant", count: 41 },
  { code: "FREQ-CAP", label: "Frequency cap exceeded", count: 29 },
];

export function denialDriverShares(): { code: string; label: string; percent: number }[] {
  const total = DENIAL_DRIVERS.reduce((s, d) => s + d.count, 0);
  return DENIAL_DRIVERS.map((d) => ({
    code: d.code,
    label: d.label,
    percent: Math.round((d.count / total) * 1000) / 10,
  }));
}
