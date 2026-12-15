export const APP_NAME = "PreAuthOS";
export const APP_TAGLINE = "Privacy-first, rule-backed AI pre-authorization engine for healthcare";

/**
 * Persistent regulatory disclaimer. Render in the UI footer and on every
 * generated PDF / letter.
 */
export const NON_SAMD_DISCLAIMER =
  "PreAuthOS is an administrative documentation aid. It is not a medical device (non-SaMD) and does not diagnose, treat or provide clinical advice. All clinical decisions remain the responsibility of the licensed provider.";

export const ILLUSTRATIVE_FEES_DISCLAIMER =
  "Policy rules, fee guides, frequency limits and co-pay tiers shown are illustrative encodings for demonstration. Verify against the payer's current official documentation before submitting a claim. Not affiliated with or endorsed by any payer.";

export const ZERO_PHI_NOTICE =
  "Identifiers are tokenized in your browser before any data is sent. The server rejects requests containing unredacted PHI.";

export const FULL_DISCLAIMER = `${NON_SAMD_DISCLAIMER} ${ILLUSTRATIVE_FEES_DISCLAIMER}`;

/** Upper bound on JSON request bodies accepted by API routes. */
export const MAX_BODY_BYTES = 64 * 1024;
/** Upper bound on free-text clinical notes. */
export const MAX_NOTES_CHARS = 8_000;
