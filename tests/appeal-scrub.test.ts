import { describe, expect, it } from "vitest";
import { DENIAL_SEPARATOR, scrubAppealPayload } from "@/lib/ui/appeal-utils";
import { containsRawPhi, restorePhi } from "@/lib/phi-scrubber";

describe("scrubAppealPayload", () => {
  const rawNotes =
    "Patient: Jordan Avery, CDCP ID 12345678901, phone (416) 555-0199. Pain on biting at 46.";
  const denialReason = "Denied for Mrs. Avery; reviewer callback 647-555-0142.";
  const knownNames = ["Jordan Avery"];

  it("tokenizes PHI in the denial reason before send and keeps notes scrubbed", () => {
    const result = scrubAppealPayload(rawNotes, denialReason, knownNames);
    expect(containsRawPhi(result.notesText)).toBe(false);
    expect(containsRawPhi(result.denialText)).toBe(false);
    expect(result.notesText).toContain("[PATIENT_NAME]");
    expect(result.notesText).toContain("[CDCP_ID]");
    // The denial reason's PHI is tokenized too, never sent raw.
    expect(result.denialText).not.toContain("Avery");
    expect(result.denialText).not.toContain("647-555-0142");
    expect(result.denialText).toContain("[PATIENT_NAME_2]");
    expect(result.denialText).toContain("[PHONE_2]");
  });

  it("assigns non-colliding token indices across notes and denial reason", () => {
    const result = scrubAppealPayload(rawNotes, denialReason, knownNames);
    // Notes' phone and the denial's phone are different values → distinct tokens.
    expect(result.vault["[PHONE]"]).toBe("(416) 555-0199");
    expect(result.vault["[PHONE_2]"]).toBe("647-555-0142");
    // Notes' name and the denial's honorific mention are different values.
    expect(result.vault["[PATIENT_NAME]"]).toBe("Jordan Avery");
    expect(result.vault["[PATIENT_NAME_2]"]).toBe("Avery");
    // Every vault key is unique (a collision would overwrite an entry).
    expect(new Set(Object.values(result.vault)).size).toBe(Object.keys(result.vault).length);
  });

  it("reuses the same token when the identical value appears in both parts", () => {
    const result = scrubAppealPayload(
      "Call patient at (416) 555-0199 before Friday.",
      "Reviewer left a message at (416) 555-0199.",
      [],
    );
    expect(result.notesText).toContain("[PHONE]");
    expect(result.denialText).toContain("[PHONE]"); // same value, same token
    expect(result.vault["[PHONE]"]).toBe("(416) 555-0199");
    expect(result.vault["[PHONE_2]"]).toBeUndefined();
  });

  it("round-trips both parts losslessly through the merged vault", () => {
    const result = scrubAppealPayload(rawNotes, denialReason, knownNames);
    const combined = `${result.notesText}${DENIAL_SEPARATOR}${result.denialText}`;
    expect(restorePhi(combined, result.vault)).toBe(`${rawNotes}${DENIAL_SEPARATOR}${denialReason}`);
    // A server letter containing tokens from either part restores cleanly.
    const letter = `Re: ${result.notesText.slice(0, 40)} … callback ${result.denialText}`;
    const restored = restorePhi(letter, result.vault);
    expect(restored).toContain("Jordan Avery");
    expect(restored).toContain("647-555-0142");
    expect(containsRawPhi(restored)).toBe(true); // re-hydration is local-only
  });

  it("handles empty notes and empty denial reasons", () => {
    const onlyDenial = scrubAppealPayload("", "Denied: call 647-555-0142.", []);
    expect(onlyDenial.notesText).toBe("");
    expect(onlyDenial.denialText).toContain("[PHONE]");
    const onlyNotes = scrubAppealPayload(rawNotes, "", knownNames);
    expect(onlyNotes.denialText).toBe("");
    expect(containsRawPhi(onlyNotes.notesText)).toBe(false);
    expect(containsRawPhi(scrubAppealPayload("", "", []).notesText)).toBe(false);
  });
});
