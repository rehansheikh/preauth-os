"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { LOCALE_STORAGE_KEY, t, type Locale, type MessageKey } from "./messages";

/**
 * Tiny locale store: no React, safe under SSR. `useSyncExternalStore` renders
 * the server snapshot ("en") during hydration and reconciles with the stored
 * client value immediately after — the officially supported pattern, so there
 * are zero hydration mismatches and no setState-in-effect.
 */

let current: Locale | null = null;
const listeners = new Set<() => void>();

function readStored(): Locale {
  if (typeof window === "undefined") return "en";
  try {
    return window.localStorage.getItem(LOCALE_STORAGE_KEY) === "fr" ? "fr" : "en";
  } catch {
    return "en";
  }
}

function getSnapshot(): Locale {
  if (current === null) current = readStored();
  return current;
}

function getServerSnapshot(): Locale {
  return "en";
}

export function setLocale(locale: Locale): void {
  current = locale;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    /* storage unavailable (private mode) — preference is session-only */
  }
  if (typeof document !== "undefined") document.documentElement.lang = locale;
  for (const listener of listeners) listener();
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  // Keep multiple tabs of the clinic in sync.
  const onStorage = (event: StorageEvent) => {
    if (event.key === LOCALE_STORAGE_KEY) {
      current = null; // re-read lazily
      for (const listener of listeners) listener();
    }
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  /** Translate a message key in the active locale. */
  t: (key: MessageKey) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function LocaleProvider({ children }: { children: ReactNode }) {
  const locale = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  // Keep <html lang> in sync for assistive tech. No state involved.
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const set = useCallback((next: Locale) => setLocale(next), []);
  const value = useMemo<I18nContextValue>(
    () => ({ locale, setLocale: set, t: (key: MessageKey) => t(locale, key) }),
    [locale, set],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (ctx === null) throw new Error("useI18n must be used inside <LocaleProvider>");
  return ctx;
}
