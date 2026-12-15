const TOKEN_RE = /\[(?:PATIENT_NAME|DOB|CDCP_ID|PHONE|EMAIL|POSTAL_CODE)(?:_\d+)?\]/g;

export interface TextSegment {
  text: string;
  isToken: boolean;
}

/**
 * Splits de-identified text into plain and token segments so the Privacy
 * Shield view can color-highlight tokens such as `[CDCP_ID]`.
 */
export function tokenizeSegments(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const m of text.matchAll(TOKEN_RE)) {
    if (m.index > cursor) segments.push({ text: text.slice(cursor, m.index), isToken: false });
    segments.push({ text: m[0], isToken: true });
    cursor = m.index + m[0].length;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), isToken: false });
  return segments;
}

/** Distinct Tailwind classes per PHI token type. */
export const TOKEN_COLORS: Record<string, string> = {
  PATIENT_NAME: "bg-violet-100 text-violet-800 border-violet-300",
  DOB: "bg-sky-100 text-sky-800 border-sky-300",
  CDCP_ID: "bg-amber-100 text-amber-800 border-amber-300",
  PHONE: "bg-emerald-100 text-emerald-800 border-emerald-300",
  EMAIL: "bg-pink-100 text-pink-800 border-pink-300",
  POSTAL_CODE: "bg-orange-100 text-orange-800 border-orange-300",
};

/** Highlight classes for a token such as `[CDCP_ID_2]` → its type's color. */
export function tokenClass(token: string): string {
  const base = token.replace(/^\[|\]$/g, "").replace(/_\d+$/, "");
  return TOKEN_COLORS[base] ?? "bg-slate-100 text-slate-800 border-slate-300";
}
