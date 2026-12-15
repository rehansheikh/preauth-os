import { PolicyPackSchema, type PolicyPack } from "../schema";
import cdcp2026 from "./cdcp-2026.json";
import sunlifePrivate from "./sunlife-private.json";
import usDeltaDental from "./us-delta-dental.json";
import ontarioHcaiRehab from "./ontario-hcai-rehab.json";

/**
 * Pack registry. Every pack is validated against PolicyPackSchema at module
 * load, so a malformed pack fails the build and tests instead of quietly
 * giving wrong guidance at runtime.
 */
const RAW_PACKS: unknown[] = [cdcp2026, sunlifePrivate, usDeltaDental, ontarioHcaiRehab];

function loadPacks(raw: unknown[]): ReadonlyMap<string, PolicyPack> {
  const map = new Map<string, PolicyPack>();
  for (const r of raw) {
    const parsed = PolicyPackSchema.safeParse(r);
    if (!parsed.success) {
      const id = (r as { id?: unknown })?.id ?? "<unknown>";
      throw new Error(
        `Invalid policy pack ${String(id)}: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
      );
    }
    if (map.has(parsed.data.id)) throw new Error(`Duplicate policy pack id ${parsed.data.id}`);
    map.set(parsed.data.id, parsed.data);
  }
  return map;
}

const PACKS = loadPacks(RAW_PACKS);

export const DEFAULT_PACK_ID = "cdcp-2026";

export function getPack(id: string): PolicyPack | undefined {
  return PACKS.get(id);
}

export function listPacks(): PolicyPack[] {
  return [...PACKS.values()];
}

/** Lightweight summary for pickers / the `/api/policies` endpoint. */
export interface PackSummary {
  id: string;
  name: string;
  version: string;
  effectiveDate: string;
  status: PolicyPack["status"];
  codeSystem: PolicyPack["codeSystem"];
  payer: PolicyPack["payer"];
  source: PolicyPack["source"];
  procedureCount: number;
  exclusionCount: number;
  appealWindowDays: number;
  approvalValidityMonths: number;
  copayTiers: { id: string; label: string; copayPercent: number }[];
  procedures: { code: string; description: string; category: string }[];
}

export function summarizePack(p: PolicyPack): PackSummary {
  return {
    id: p.id,
    name: p.name,
    version: p.version,
    effectiveDate: p.effectiveDate,
    status: p.status,
    codeSystem: p.codeSystem,
    payer: p.payer,
    source: p.source,
    procedureCount: p.procedures.length,
    exclusionCount: p.exclusions.length,
    appealWindowDays: p.appeal.windowDays,
    approvalValidityMonths: p.approval.validityMonths,
    copayTiers: p.copayTiers.map(({ id, label, copayPercent }) => ({ id, label, copayPercent })),
    procedures: p.procedures.map(({ code, description, category }) => ({ code, description, category })),
  };
}

export { loadPacks as _loadPacksForTest };
