"use client";

import { useI18n } from "@/lib/i18n/LocaleProvider";

/**
 * Persistent regulatory footer — extracted to a client component so the
 * non-SaMD + illustrative-fees disclaimer translates live between English
 * and Canadian French along with the rest of the UI.
 */
export function RegulatoryFooter() {
  const { t } = useI18n();
  return (
    <footer className="border-t border-slate-200 bg-white px-4 py-4 text-xs leading-5 text-slate-500 sm:px-6">
      <p className="mx-auto max-w-6xl">{t("footer.regulatory")}</p>
    </footer>
  );
}
