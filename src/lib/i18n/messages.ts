/**
 * Typed bilingual message catalog (English / Canadian French).
 *
 * The strings live in `catalog.json` as paired `{ "en", "fr" }` entries —
 * a single data file instead of two parallel object literals (SonarQube
 * Quality Gate: duplication on new code ≤ 3%). This thin wrapper restores
 * full compile-time safety: `MessageKey` is the literal key union of the
 * JSON, and the `PairedCatalog` assignment below fails the build if any
 * entry is missing a locale. Zero external i18n dependencies. Engine
 * messages, policy citations and API contracts stay in their official
 * language by design — this catalog is UI chrome only.
 */
import catalog from "./catalog.json";

export type Locale = "en" | "fr";

export const LOCALE_STORAGE_KEY = "preauthos:locale";

type PairedEntry = { en: string; fr: string };
type PairedCatalog = { [K in keyof typeof catalog]: PairedEntry };

/** Compile-time guard: every catalog entry must supply both locales. */
const paired: PairedCatalog = catalog;

export type MessageKey = keyof typeof catalog;

/** Flat per-locale records (mutable by design: tests exercise the fallback chain). */
export const en = Object.fromEntries(
  (Object.keys(paired) as MessageKey[]).map((k) => [k, paired[k].en]),
) as Record<MessageKey, string>;
export const fr = Object.fromEntries(
  (Object.keys(paired) as MessageKey[]).map((k) => [k, paired[k].fr]),
) as Record<MessageKey, string>;

export const messages: Record<Locale, Record<MessageKey, string>> = { en, fr };

/** Lookup with a safe fallback chain: locale → en → key. */
export function t(locale: Locale, key: MessageKey): string {
  return messages[locale][key] || messages.en[key] || key;
}

/** Substitutes `{name}` placeholders in a template string. */
export function fmt(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, name: string) =>
    Object.hasOwn(vars, name) ? String(vars[name]) : "",
  );
}
