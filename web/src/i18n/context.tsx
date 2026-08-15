import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { setApiLanguage } from "../lib/api";
import {
  centsToInput,
  formatCents,
  formatCentsAxis,
  formatPercent,
  formatSavingsRate,
} from "../lib/format";
import {
  monthLabel,
  monthLabelFromDate,
  monthName,
  monthShortLabel,
} from "../lib/month";
import { accountLabel } from "./accounts";
import { categoryLabel } from "./categories";
import { MESSAGES, isLang, type Lang, type Messages } from "./messages";
import { presetLabel } from "./presets";

/**
 * Language state for the whole UI (phase 7).
 *
 * The choice is remembered in localStorage and wins over everything; without a
 * stored choice the server's default applies (KASSENSTURZ_DEFAULT_LANG, set only
 * in the public demo deploy — see docs/deploy.md), and without that, German.
 *
 * Alongside the message catalog the context also hands out the locale-bound
 * formatters. Passing `lang` into formatCents/monthLabel at ~100 call sites
 * would be noise and, worse, easy to forget in one spot — a single German
 * "1.234,56 €" in an otherwise English page is exactly the kind of detail this
 * feature exists to avoid.
 */

const STORAGE_KEY = "kassensturz.lang";

interface Formatters {
  cents: (cents: number) => string;
  centsAxis: (cents: number) => string;
  centsToInput: (cents: number) => string;
  percent: (ratio: number) => string;
  savingsRate: (rate: number | null) => string;
  monthLabel: (ym: string) => string;
  monthLabelFromDate: (isoDate: string) => string;
  monthName: (ym: string) => string;
  monthShortLabel: (ym: string) => string;
  category: (name: string) => string;
  account: (name: string) => string;
  preset: (id: string, serverLabel: string) => string;
}

interface I18nValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  m: Messages;
  fmt: Formatters;
}

const I18nContext = createContext<I18nValue | null>(null);

/** The stored choice, or null when none was made (or storage is unavailable). */
export function readStoredLang(): Lang | null {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isLang(stored) ? stored : null;
  } catch {
    // Private mode / disabled storage: not an error, just no stored choice.
    return null;
  }
}

export function LanguageProvider({
  initialLang,
  children,
}: {
  initialLang: Lang;
  children: ReactNode;
}) {
  const [lang, setLangState] = useState<Lang>(initialLang);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Choice still applies for this session; it just will not be remembered.
    }
  }, []);

  // Keeps the document language honest for screen readers and browser
  // translation prompts, and lets api.ts throw errors in the right language.
  useEffect(() => {
    document.documentElement.lang = lang;
    setApiLanguage(lang);
  }, [lang]);

  const value = useMemo<I18nValue>(
    () => ({
      lang,
      setLang,
      m: MESSAGES[lang],
      fmt: {
        cents: (cents) => formatCents(cents, lang),
        centsAxis: (cents) => formatCentsAxis(cents, lang),
        centsToInput: (cents) => centsToInput(cents, lang),
        percent: (ratio) => formatPercent(ratio, lang),
        savingsRate: (rate) => formatSavingsRate(rate, lang),
        monthLabel: (ym) => monthLabel(ym, lang),
        monthLabelFromDate: (isoDate) => monthLabelFromDate(isoDate, lang),
        monthName: (ym) => monthName(ym, lang),
        monthShortLabel: (ym) => monthShortLabel(ym, lang),
        category: (name) => categoryLabel(name, lang),
        account: (name) => accountLabel(name, lang),
        preset: (id, serverLabel) => presetLabel(id, serverLabel, lang),
      },
    }),
    [lang, setLang],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (ctx === null) {
    throw new Error("useI18n must be used inside <LanguageProvider>");
  }
  return ctx;
}
