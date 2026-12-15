import { describe, expect, it } from "vitest";
import { containsRawPhi, detectPhi, rawPhiTypes, restorePhi, scrubPhi } from "@/lib/phi-scrubber";
import { SEED_CASES } from "@/lib/seed-cases";

describe("phi-scrubber — detection", () => {
  it("tokenizes a labeled patient name and later honorific mentions", () => {
    const { text, vault } = scrubPhi("Patient: Jordan Avery presents. Mr. Avery reports pain.");
    expect(text).toBe("Patient: [PATIENT_NAME] presents. Mr. [PATIENT_NAME_2] reports pain.");
    expect(vault["[PATIENT_NAME]"]).toBe("Jordan Avery");
    expect(vault["[PATIENT_NAME_2]"]).toBe("Avery");
  });

  it("tokenizes DOB in ISO, numeric and long-form formats, keeping the label", () => {
    expect(scrubPhi("DOB: 1974-03-18").text).toBe("DOB: [DOB]");
    expect(scrubPhi("born on 12/07/1982").text).toBe("born on [DOB]");
    expect(scrubPhi("Date of Birth: March 9, 1959.").text).toBe("Date of Birth: [DOB].");
  });

  it("does not treat unlabeled clinical dates as DOB", () => {
    expect(scrubPhi("Radiograph taken 2026-03-01.").text).toBe("Radiograph taken 2026-03-01.");
  });

  it("tokenizes 11-digit CDCP IDs, including grouped forms", () => {
    expect(scrubPhi("CDCP ID 12345678901").text).toBe("CDCP ID [CDCP_ID]");
    expect(scrubPhi("member 987 6543 2109").text).toBe("member [CDCP_ID]");
    // 12 digits is not a CDCP ID
    expect(rawPhiTypes("ref 123456789012")).not.toContain("CDCP_ID");
  });

  it("tokenizes North American phone numbers in common formats", () => {
    for (const p of ["(416) 555-0199", "416-555-0199", "+1 416 555 0199", "4165550199"]) {
      expect(scrubPhi(`call ${p} today`).text).toBe("call [PHONE] today");
    }
  });

  it("tokenizes emails and Canadian postal codes", () => {
    expect(scrubPhi("jordan.avery@example.com").text).toBe("[EMAIL]");
    expect(scrubPhi("Toronto M5V 2T6 / h2x1y4").text).toBe("Toronto [POSTAL_CODE] / [POSTAL_CODE_2]");
  });

  it("does not flag procedure codes, tooth numbers or CDT codes", () => {
    const clinical = "Requesting 27211 and 25711 on tooth 46; D2740 on #30; scaling 43424 x1; 6 mm pockets.";
    expect(containsRawPhi(clinical)).toBe(false);
    expect(scrubPhi(clinical).text).toBe(clinical);
  });

  it("redacts names supplied via knownNames even without a label", () => {
    const { text } = scrubPhi("Followed up with Priya regarding Raman family history.", {
      knownNames: ["Priya Raman"],
    });
    expect(text).toBe("Followed up with [PATIENT_NAME] regarding [PATIENT_NAME_2] family history.");
  });

  it("reuses the same token for repeated identical values", () => {
    const { text, counts } = scrubPhi("a@b.co then again a@b.co");
    expect(text).toBe("[EMAIL] then again [EMAIL]");
    expect(counts.EMAIL).toBe(1);
  });
});

describe("phi-scrubber — round trip & firewall", () => {
  it.each(SEED_CASES.map((c) => [c.id, c.rawNotes] as const))(
    "round-trips seed case %s losslessly and leaves no raw PHI",
    (_id, raw) => {
      const { text, vault } = scrubPhi(raw);
      expect(containsRawPhi(text)).toBe(false);
      expect(restorePhi(text, vault)).toBe(raw);
      expect(Object.keys(vault).length).toBeGreaterThanOrEqual(4);
    },
  );

  it("redacts every identifier type in the crown seed case", () => {
    const { counts } = scrubPhi(SEED_CASES[0].rawNotes);
    for (const t of ["PATIENT_NAME", "DOB", "CDCP_ID", "PHONE", "EMAIL", "POSTAL_CODE"] as const) {
      expect(counts[t]).toBeGreaterThan(0);
    }
  });

  it("containsRawPhi ignores tokens and detects raw values", () => {
    expect(containsRawPhi("Patient: [PATIENT_NAME], DOB: [DOB], ID [CDCP_ID]")).toBe(false);
    expect(containsRawPhi("Patient: Jane Doe")).toBe(true);
    expect(rawPhiTypes("call 416-555-0199")).toEqual(["PHONE"]);
  });

  it("restorePhi leaves unknown tokens untouched", () => {
    expect(restorePhi("Hi [PATIENT_NAME] [EMAIL_9]", { "[PATIENT_NAME]": "Jane" })).toBe("Hi Jane [EMAIL_9]");
  });

  it("detectPhi returns non-overlapping, ordered spans", () => {
    const f = detectPhi("Patient: Jane Doe, jane@x.io, 416-555-0199");
    for (let i = 1; i < f.length; i++) expect(f[i].start).toBeGreaterThanOrEqual(f[i - 1].end);
  });
});
