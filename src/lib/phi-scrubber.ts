/**
 * Zero-PHI scrubber.
 *
 * Runs in the browser before any text leaves the device. It detects common
 * direct identifiers and swaps them for reversible tokens. The token → value
 * vault never leaves the client, so only de-identified text reaches the server
 * (where `containsRawPhi` acts as a second-line firewall).
 *
 * Pattern-based detection is a best-effort safety net, not a guarantee of
 * de-identification. Users must still review text before submitting.
 */

export type PhiType = "PATIENT_NAME" | "DOB" | "CDCP_ID" | "PHONE" | "EMAIL" | "POSTAL_CODE";

export const PHI_TYPES: readonly PhiType[] = [
  "PATIENT_NAME",
  "DOB",
  "CDCP_ID",
  "PHONE",
  "EMAIL",
  "POSTAL_CODE",
];

export interface PhiFinding {
  type: PhiType;
  start: number;
  end: number;
  value: string;
}

export interface ScrubResult {
  /** De-identified text containing tokens such as `[PATIENT_NAME]`. */
  text: string;
  /** Token → original value. Keep client-side only; never send to the server. */
  vault: Record<string, string>;
  /** Count of distinct values per type. */
  counts: Record<PhiType, number>;
}

export interface ScrubOptions {
  /** Extra names to always redact (e.g. from the practice's own patient record). */
  knownNames?: readonly string[];
}

// ---------------------------------------------------------------------------
// Detectors. Each uses the `d` flag and a named group `v` marking the span to
// redact, so labels like "DOB:" stay readable while the value is tokenized.
// ---------------------------------------------------------------------------

/** Capitalized name word: Jane, McDonald, O'Brien, Anne-Marie. Excludes ALL-CAPS labels like DOB. */
const NAME_WORD = String.raw`[A-Z](?:[a-z]|['’][A-Z])[A-Za-z'’-]*`;
const FULL_NAME = String.raw`${NAME_WORD}(?:[ \t]+${NAME_WORD}){0,3}`;

const MONTH = String.raw`(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?`;
const DATE = String.raw`(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|${MONTH}\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+${MONTH},?\s+\d{4})`;

interface Detector {
  type: PhiType;
  re: RegExp;
}

const DETECTORS: readonly Detector[] = [
  {
    type: "EMAIL",
    re: /(?<v>\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b)/dg,
  },
  {
    type: "DOB",
    re: new RegExp(
      String.raw`\b(?:DOB|D\.O\.B\.?|[Dd]ate\s+of\s+[Bb]irth|[Bb]irth\s*[Dd]ate|[Bb]orn(?:\s+on)?)\s*[:#-]?\s*(?<v>${DATE})`,
      "dg",
    ),
  },
  {
    // CDCP member IDs are 11 digits; allow common 3-4-4 grouping.
    type: "CDCP_ID",
    re: /(?<![\d-])(?<v>\d{11}|\d{3}[ -]\d{4}[ -]\d{4})(?![\d-])/dg,
  },
  {
    // North American numbers: (416) 555-0199, 416-555-0199, +1 416 555 0199, 4165550199
    type: "PHONE",
    re: /(?<![\d-])(?<v>(?:\+?1[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]?\d{3}[ .-]?\d{4})(?![\d-])/dg,
  },
  {
    // Canadian postal code: A1A 1A1 (no D, F, I, O, Q, U; first letter also not W, Z)
    type: "POSTAL_CODE",
    re: /\b(?<v>[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d)\b/dgi,
  },
  {
    type: "PATIENT_NAME",
    re: new RegExp(
      String.raw`\b(?:[Pp]atient(?:[ \t]+[Nn]ame)?|PATIENT(?:[ \t]+NAME)?|[Pp]t\.?|[Nn]ame|NAME|[Cc]lient|[Mm]ember)[ \t]*[:#-][ \t]*(?<v>${FULL_NAME})`,
      "dg",
    ),
  },
  {
    type: "PATIENT_NAME",
    re: new RegExp(String.raw`\b(?:Mr|Mrs|Ms|Miss|Mx)\.?[ \t]+(?<v>${FULL_NAME})`, "dg"),
  },
];

const TOKEN_RE = /\[(?:PATIENT_NAME|DOB|CDCP_ID|PHONE|EMAIL|POSTAL_CODE)(?:_\d+)?\]/g;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function runDetector(text: string, det: Detector): PhiFinding[] {
  const out: PhiFinding[] = [];
  det.re.lastIndex = 0;
  for (const m of text.matchAll(det.re)) {
    const span = m.indices?.groups?.v;
    const value = m.groups?.v;
    if (!span || !value) continue;
    out.push({ type: det.type, start: span[0], end: span[1], value });
  }
  return out;
}

/** Spans already covered by tokens must never be re-detected. */
function tokenSpans(text: string): Array<[number, number]> {
  return [...text.matchAll(TOKEN_RE)].map((m) => [m.index, m.index + m[0].length]);
}

/**
 * Finds raw PHI in `text`. Overlapping findings are resolved by detector
 * order (more specific first), then by longest match.
 */
export function detectPhi(text: string, options: ScrubOptions = {}): PhiFinding[] {
  const raw: PhiFinding[] = [];
  for (const det of DETECTORS) raw.push(...runDetector(text, det));

  // Expand: every detected or known name is also redacted wherever else it
  // appears, including its individual parts (e.g. "Mrs. Doe" later on).
  const names = new Set<string>(
    [...(options.knownNames ?? []), ...raw.filter((f) => f.type === "PATIENT_NAME").map((f) => f.value)]
      .map((n) => n.trim())
      .filter((n) => n.length >= 2),
  );
  const nameVariants = new Set<string>();
  for (const n of names) {
    nameVariants.add(n);
    for (const part of n.split(/\s+/)) if (part.length >= 3) nameVariants.add(part);
  }
  // Longest first so full names win over their parts.
  for (const variant of [...nameVariants].sort((a, b) => b.length - a.length)) {
    const re = new RegExp(String.raw`(?<![\w'’-])${escapeRegExp(variant)}(?![\w'’-])`, "g");
    for (const m of text.matchAll(re)) {
      raw.push({ type: "PATIENT_NAME", start: m.index, end: m.index + m[0].length, value: m[0] });
    }
  }

  const blocked = tokenSpans(text);
  const overlaps = (a: { start: number; end: number }, s: number, e: number) => a.start < e && s < a.end;

  const accepted: PhiFinding[] = [];
  // Stable priority: detector order is preserved in `raw`, then longer spans.
  const priority = (f: PhiFinding) => PRIORITY[f.type];
  const sorted = [...raw].sort(
    (a, b) => priority(a) - priority(b) || b.end - b.start - (a.end - a.start) || a.start - b.start,
  );
  for (const f of sorted) {
    if (blocked.some(([s, e]) => overlaps(f, s, e))) continue;
    if (accepted.some((g) => overlaps(f, g.start, g.end))) continue;
    accepted.push(f);
  }
  return accepted.sort((a, b) => a.start - b.start);
}

const PRIORITY: Record<PhiType, number> = {
  EMAIL: 0,
  DOB: 1,
  CDCP_ID: 2,
  PHONE: 3,
  POSTAL_CODE: 4,
  PATIENT_NAME: 5,
};

/**
 * Replaces PHI with reversible tokens. The first distinct value of a type
 * becomes `[TYPE]`, later distinct values become `[TYPE_2]`, `[TYPE_3]`, …
 * Repeated occurrences of the same value reuse the same token.
 */
export function scrubPhi(text: string, options: ScrubOptions = {}): ScrubResult {
  const findings = detectPhi(text, options);
  const vault: Record<string, string> = {};
  const valueToToken = new Map<string, string>();
  const counts = Object.fromEntries(PHI_TYPES.map((t) => [t, 0])) as Record<PhiType, number>;

  let out = "";
  let cursor = 0;
  for (const f of findings) {
    const key = `${f.type}\u0000${f.value}`;
    let token = valueToToken.get(key);
    if (!token) {
      counts[f.type] += 1;
      token = counts[f.type] === 1 ? `[${f.type}]` : `[${f.type}_${counts[f.type]}]`;
      valueToToken.set(key, token);
      vault[token] = f.value;
    }
    out += text.slice(cursor, f.start) + token;
    cursor = f.end;
  }
  out += text.slice(cursor);
  return { text: out, vault, counts };
}

/** Restores tokens using the client-side vault (e.g. for the final, local PDF). */
export function restorePhi(text: string, vault: Readonly<Record<string, string>>): string {
  return text.replace(TOKEN_RE, (tok) => (Object.hasOwn(vault, tok) ? vault[tok] : tok));
}

/** Server-side firewall check: true if any raw (untokenized) PHI is present. */
export function containsRawPhi(text: string): boolean {
  return detectPhi(text).length > 0;
}

/** Which PHI types are present (types only, never values; safe to return to the client). */
export function rawPhiTypes(text: string): PhiType[] {
  return [...new Set(detectPhi(text).map((f) => f.type))];
}
