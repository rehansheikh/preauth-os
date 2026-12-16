import { describe, expect, it } from "vitest";
import {
  en,
  fmt,
  fr,
  messages,
  t,
  type Locale,
  type MessageKey,
} from "@/lib/i18n/messages";

const enKeys = Object.keys(en).sort();
const frKeys = Object.keys(fr).sort();

describe("i18n catalog — key parity", () => {
  it("has 100% key parity: no missing, no extra keys in fr", () => {
    expect(frKeys).toEqual(enKeys);
    expect(enKeys.length).toBeGreaterThan(150); // substantial catalog, not a stub
  });

  it("contains no empty strings in either locale", () => {
    for (const key of enKeys) {
      expect((en as Record<string, string>)[key], `empty en value for ${key}`).not.toBe("");
    }
    for (const key of frKeys) {
      expect((fr as Record<string, string>)[key], `empty fr value for ${key}`).not.toBe("");
    }
  });
});

describe("i18n catalog — real French, proper accents", () => {
  const CORE_LABELS: MessageKey[] = [
    "tab.studio",
    "tab.copay",
    "tab.appeals",
    "tab.tracker",
    "tab.dso",
    "role.dentist",
    "role.frontDesk",
    "role.dso",
    "shell.blurPhi",
    "privacy.active",
    "studio.title",
    "readiness.title",
    "copilot.title",
    "copay.title",
    "appeals.letter",
    "tracker.title",
    "analytics.title",
    "dso.title",
    "inspect.title",
  ];

  it("translates every core UI label (fr differs from en)", () => {
    for (const key of CORE_LABELS) {
      expect(fr[key], `${key} is untranslated`).not.toBe(en[key]);
    }
  });

  it("uses the exact Canadian dental/healthcare French terms requested", () => {
    expect(fr["tab.studio"]).toBe("Studio de conformité");
    expect(fr["tab.copay"]).toBe("Estimateur de co-paiement");
    expect(fr["tab.appeals"]).toBe("Appels de refus");
    expect(fr["tab.tracker"]).toBe("Suivi des préautorisations");
    expect(fr["tab.dso"]).toBe("Analytique et DSO");
    expect(fr["role.dentist"]).toBe("Dentiste");
    expect(fr["role.frontDesk"]).toBe("Accueil");
    expect(fr["role.dso"]).toBe("Siège DSO");
    expect(fr["shell.blurPhi"]).toBe("Masquer les RPS");
    expect(fr["shell.tagline"]).toContain("Zéro-RPS");
  });

  it("renders proper French accents across the catalog", () => {
    const accented = frKeys.filter((k) => /[éèêëàâçôûîÉÈÀÇ]/.test((fr as Record<string, string>)[k]));
    expect(accented.length).toBeGreaterThan(80); // accents are pervasive, not occasional
    expect(fr["appeals.title"]).toContain("générateur d'appel");
    expect(fr["analytics.medianCycle"]).toContain("Délai");
    expect(fr["evidence.perio_chart_6pt"]).toContain("parodontal");
  });

  it("keeps the French citation note exactly as specified", () => {
    expect(fr["readiness.frNote"]).toBe(
      "Les citations des règles demeurent dans la langue officielle du guide de l'assureur.",
    );
  });
});

describe("t() lookup and fallback safety", () => {
  it("returns the locale's own string for both locales", () => {
    expect(t("en", "tab.studio")).toBe("Readiness Studio");
    expect(t("fr", "tab.studio")).toBe("Studio de conformité");
    expect(t("en", "appeals.generate")).toBe(en["appeals.generate"]);
    expect(t("fr", "appeals.generate")).toBe(fr["appeals.generate"]);
  });

  it("falls back to English when a locale value is blank, and to the key when both are blank", () => {
    const key = "tab.studio" as MessageKey;
    const originalFr = messages.fr[key];
    const originalEn = messages.en[key];
    try {
      messages.fr[key] = "";
      expect(t("fr", key)).toBe(originalEn); // fr blank → en
      messages.en[key] = "";
      expect(t("fr", key)).toBe(key); // both blank → key (never crashes)
      expect(t("en", key)).toBe(key);
    } finally {
      messages.fr[key] = originalFr;
      messages.en[key] = originalEn;
    }
    // Restored.
    expect(t("fr", key)).toBe("Studio de conformité");
  });

  it("treats unknown locales safely by construction (type-level only)", () => {
    // Locale is a closed union; a rogue value fails loudly at the lookup
    // rather than silently rendering the wrong catalog.
    const rogue = "es" as unknown as Locale;
    expect(messages[rogue]).toBeUndefined();
    expect(() => t(rogue, "tab.studio")).toThrow();
  });
});

describe("fmt() placeholder substitution", () => {
  it("substitutes named placeholders", () => {
    expect(fmt(t("en", "appeals.deadline"), { d: "2027-01-19", n: 35, w: 60 })).toBe(
      "Reconsideration deadline: 2027-01-19 — 35 day(s) left of the 60-day window.",
    );
    expect(fmt(t("fr", "appeals.deadline"), { d: "2027-01-19", n: 35, w: 60 })).toBe(
      "Date limite de réexamen : 2027-01-19 — 35 jour(s) restant(s) sur 60 jours.",
    );
    expect(fmt(t("fr", "analytics.seedsIncluded"), { n: 4 })).toBe(
      "Inclut 4 amorce(s) synthétique(s) du pipeline",
    );
  });

  it("leaves unknown placeholders empty and handles none", () => {
    expect(fmt("{a} {b}", { a: 1 })).toBe("1 ");
    expect(fmt("no placeholders", {})).toBe("no placeholders");
  });
});

describe("live-QA regression — DSO KPI card labels render translated titles", () => {
  const DSO_KPI_KEYS: MessageKey[] = [
    "dso.kpiFirstPass",
    "dso.kpiProtected",
    "dso.kpiAppeals",
    "dso.kpiHours",
  ];

  it("translates every DSO KPI key in both locales — never the raw key", () => {
    for (const key of DSO_KPI_KEYS) {
      const enTitle = t("en", key);
      const frTitle = t("fr", key);
      expect(enTitle, `${key} rendered its raw key in EN`).not.toBe(key);
      expect(frTitle, `${key} rendered its raw key in FR`).not.toBe(key);
      expect(frTitle, `${key} is untranslated in FR`).not.toBe(enTitle);
      expect(enTitle.trim().length).toBeGreaterThan(3);
      expect(frTitle.trim().length).toBeGreaterThan(3);
    }
  });
});
