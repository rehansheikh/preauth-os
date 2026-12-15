import { scrubPhi } from "@/lib/phi-scrubber";

/** Whole days from `todayIso` until `deadlineIso` (negative once past). */
export function daysRemaining(deadlineIso: string, todayIso: string): number {
  const deadline = new Date(`${deadlineIso}T00:00:00Z`).getTime();
  const today = new Date(`${todayIso}T00:00:00Z`).getTime();
  if (Number.isNaN(deadline) || Number.isNaN(today)) throw new RangeError("Invalid ISO date");
  return Math.round((deadline - today) / 86_400_000);
}

/**
 * Separator used to scrub notes and the denial reason as ONE payload. The
 * scrubber never matches it (no digits, letters or PHI-like shapes), so it
 * survives scrubbing intact and the two parts can be split back out.
 */
export const DENIAL_SEPARATOR = "⁣[PREAUTHOS-DENIAL]⁣";

export interface AppealScrubResult {
  /** De-identified notes, ready to send. */
  notesText: string;
  /** De-identified denial reason, ready to send. */
  denialText: string;
  /** Single merged vault for both parts (token indices never collide). */
  vault: Record<string, string>;
}

/**
 * Scrubs the appeal payload (clinical notes + payer-supplied denial reason)
 * as one combined text so every distinct PHI value gets a unique token, then
 * splits the result back into the two outbound fields. Restoring either part
 * (or the server's letter) with `vault` is collision-free.
 */
export function scrubAppealPayload(
  rawNotes: string,
  denialReason: string,
  knownNames: readonly string[] = [],
): AppealScrubResult {
  const combined = `${rawNotes}${DENIAL_SEPARATOR}${denialReason}`;
  const { text, vault } = scrubPhi(combined, { knownNames });
  const [notesText = "", denialText = ""] = text.split(DENIAL_SEPARATOR);
  return { notesText, denialText, vault };
}
