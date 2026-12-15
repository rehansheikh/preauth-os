import { describe, expect, it } from "vitest";
import { buildCaseInput, stateFromSeed, type StudioState } from "@/lib/ui/case-input";
import { evaluateCase } from "@/rules/engine";
import { getPack } from "@/rules/packs";
import { SEED_CASES } from "@/lib/seed-cases";
import { tokenClass, TOKEN_COLORS } from "@/lib/ui/highlight";
import { composeRawText } from "@/lib/ui/patient-block";
import { containsRawPhi, restorePhi, scrubPhi } from "@/lib/phi-scrubber";

const cdcp = getPack("cdcp-2026")!;
const scalingSeed = SEED_CASES.find((c) => c.id === "demo-extra-scaling")!;
const crownSeed = SEED_CASES.find((c) => c.id === "demo-crown-46")!;

describe("regression: site-less history entries are preserved", () => {
  it("demo-extra-scaling keeps the site-less 43424 history and triggers pre-auth", () => {
    const state = stateFromSeed(cdcp, scalingSeed);
    expect(state.history).toEqual([{ code: "43424", site: "", monthsAgo: 5, quantity: 1 }]);
    const input = buildCaseInput(state, cdcp);
    expect(input.history).toEqual([{ code: "43424", monthsAgo: 5, quantity: 1 }]); // site: undefined
    const ev = evaluateCase(cdcp, input);
    expect(ev.preauthRequired).toContain("43424");
    expect(ev.verdict).toBe("ready");
  });

  it("demo-extra-scaling fails evidence checks when the evidence ages are cleared", () => {
    const state = stateFromSeed(cdcp, scalingSeed);
    const cleared: StudioState = {
      ...state,
      evidenceAges: Object.fromEntries(Object.keys(state.evidenceAges).map((k) => [k, null])),
    };
    const ev = evaluateCase(cdcp, buildCaseInput(cleared, cdcp));
    const failing = ev.items.filter((i) => i.rule === "evidence" && i.status === "fail");
    expect(failing.map((f) => f.evidenceKind).sort()).toEqual(["perio_chart_6pt", "radiograph"]);
    expect(ev.verdict).toBe("needs_attention");
  });
});

describe("regression: multi-procedure seed cases evaluate every procedure", () => {
  it("demo-crown-46 evaluates BOTH the core (25711) and the crown (27211)", () => {
    const state = stateFromSeed(cdcp, crownSeed);
    expect(state.procedureCode).toBe("25711");
    expect(state.linkedProcedures).toEqual([
      { code: "27211", site: "46", quantity: 1, enabled: true },
    ]);
    const input = buildCaseInput(state, cdcp);
    expect(input.procedures.map((p) => p.code)).toEqual(["25711", "27211"]);

    const ev = evaluateCase(cdcp, input);
    expect(ev.preauthRequired).toEqual(expect.arrayContaining(["25711", "27211"]));
    // Stale radiograph (14 mo) fails for both the core and the crown.
    const staleRadiographCodes = ev.items
      .filter((i) => i.evidenceKind === "radiograph" && i.status === "fail")
      .map((i) => i.procedureCode)
      .sort();
    expect(staleRadiographCodes).toEqual(["25711", "27211"]);
    // The crown additionally shows the missing 6-point perio chart.
    expect(
      ev.items.some(
        (i) =>
          i.evidenceKind === "perio_chart_6pt" &&
          i.status === "fail" &&
          i.procedureCode === "27211",
      ),
    ).toBe(true);
    expect(ev.verdict).toBe("needs_attention");
  });

  it("disabling the linked crown evaluates only the core", () => {
    const state = stateFromSeed(cdcp, crownSeed);
    const withoutCrown: StudioState = {
      ...state,
      linkedProcedures: state.linkedProcedures.map((l) => ({ ...l, enabled: false })),
    };
    const ev = evaluateCase(cdcp, buildCaseInput(withoutCrown, cdcp));
    expect(ev.preauthRequired).toEqual(["25711"]);
    expect(ev.items.every((i) => i.procedureCode !== "27211")).toBe(true);
  });

  it("site sync keeps linked procedures on the same tooth as the primary", () => {
    const state = stateFromSeed(cdcp, crownSeed);
    // Mimics the studio's setSite(): linked lines sharing the old site move.
    const prev = state.site;
    const moved: StudioState = {
      ...state,
      site: "45",
      linkedProcedures: state.linkedProcedures.map((l) => (l.site === prev ? { ...l, site: "45" } : l)),
    };
    const input = buildCaseInput(moved, cdcp);
    expect(input.procedures.map((p) => p.site)).toEqual(["45", "45"]);
  });
});

describe("regression: token highlighting classes", () => {
  it("tokenClass strips brackets and numeric suffixes so each PHI type gets its distinct color", () => {
    expect(tokenClass("[PATIENT_NAME]")).toBe(TOKEN_COLORS.PATIENT_NAME);
    expect(tokenClass("[CDCP_ID]")).toBe(TOKEN_COLORS.CDCP_ID);
    expect(tokenClass("[DOB]")).toBe(TOKEN_COLORS.DOB);
    expect(tokenClass("[PHONE]")).toBe(TOKEN_COLORS.PHONE);
    expect(tokenClass("[EMAIL]")).toBe(TOKEN_COLORS.EMAIL);
    expect(tokenClass("[POSTAL_CODE]")).toBe(TOKEN_COLORS.POSTAL_CODE);
    // Indexed duplicates of the same type share the color.
    expect(tokenClass("[CDCP_ID_2]")).toBe(TOKEN_COLORS.CDCP_ID);
    expect(tokenClass("[PATIENT_NAME_3]")).toBe(TOKEN_COLORS.PATIENT_NAME);
    // All six types are distinct classes.
    const classes = ["PATIENT_NAME", "DOB", "CDCP_ID", "PHONE", "EMAIL", "POSTAL_CODE"].map(
      (t) => tokenClass(`[${t}]`),
    );
    expect(new Set(classes).size).toBe(6);
    // Unknown tokens fall back to the neutral class.
    expect(tokenClass("[SOMETHING_ELSE]")).not.toBe(TOKEN_COLORS.CDCP_ID);
  });
});

describe("regression: no duplicated patient header in the Privacy Shield", () => {
  it("seed notes that already carry identifiers are passed through unchanged", () => {
    const countHeader = (s: string) => (s.match(/Patient: /g) ?? []).length;
    for (const seed of SEED_CASES) {
      const composed = composeRawText(seed.patient, seed.rawNotes);
      expect(composed).toBe(seed.rawNotes.trim());
      // The header line appears exactly as often as in the original notes —
      // composeRawText never prepends a second one.
      expect(countHeader(composed)).toBe(countHeader(seed.rawNotes));
    }
    // The crown seed's original header appears exactly once, inline mentions kept.
    const crownText = composeRawText(crownSeed.patient, crownSeed.rawNotes);
    expect(crownText.match(/Patient: Jordan Avery, DOB: 1974-03-18, CDCP ID 12345678901/g)).toHaveLength(1);
    expect(crownText).toContain("Mr. Avery reports pain");
  });

  it("clean notes still get the identifier block prepended and scrub to Zero-PHI", () => {
    const patient = {
      name: "Jordan Avery",
      dob: "1974-03-18",
      memberId: "12345678901",
      phone: "(416) 555-0199",
      postal: "M5V 2T6",
    };
    const composed = composeRawText(patient, "Mild gingivitis; recall in 6 months. Mr. Avery tolerated_scaling well.");
    expect(composed).toContain("Patient: Jordan Avery");
    expect(composed).toContain("Mild gingivitis");
    const { text, vault } = scrubPhi(composed, { knownNames: [patient.name] });
    expect(containsRawPhi(text)).toBe(false);
    expect(text).toContain("[PATIENT_NAME]");
    expect(text).toContain("[CDCP_ID]");
    expect(restorePhi(text, vault)).toBe(composed);
  });

  it("empty patient fields leave the notes alone", () => {
    expect(composeRawText({ name: "", dob: "", memberId: "", phone: "", postal: "" }, "  notes  ")).toBe("notes");
  });
});
