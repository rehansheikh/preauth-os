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
