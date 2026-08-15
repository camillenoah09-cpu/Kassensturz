import type { Lang } from "../i18n/messages";

// Every formatter takes the display language and defaults to German — German is
// the app's original language, and the default keeps the pre-phase-7 call
// contract intact. Components do not pass it by hand: useI18n().fmt binds the
// active language once (see i18n/context.tsx).
//
// English uses en-GB: "€1,234.56" — euro amounts stay euro amounts, only the
// separators and the symbol position change. Nothing here converts currency.

// The one and only money formatter. Amounts arrive as integer cents from the
// API; the division by 100 happens only here, for display. Never do math with
// the formatted result.
const EUR: Record<Lang, Intl.NumberFormat> = {
  de: new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }),
  en: new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR" }),
};

export function formatCents(cents: number, lang: Lang = "de"): string {
  // `+ 0` folds negative zero (e.g. a negated zero expense sum) into plain 0 —
  // otherwise Intl would render "-0,00 €" for empty months.
  return EUR[lang].format((cents + 0) / 100);
}

// The same amount WITHOUT the currency symbol ("1.200,00" / "1,200.00") — for
// prefilling an <input> that parseEuroToCents reads back. Intl formats, we
// don't: no toFixed, no hand-rolled decimal string. Display/input only.
//
// Safe in both languages because parseEuroToCents decides on the LAST separator:
// "1,200.00" and "1.200,00" both round-trip to 120000 cents (lib/parseEuro.ts).
const EUR_PLAIN: Record<Lang, Intl.NumberFormat> = {
  de: new Intl.NumberFormat("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }),
  en: new Intl.NumberFormat("en-GB", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }),
};

export function centsToInput(cents: number, lang: Lang = "de"): string {
  return EUR_PLAIN[lang].format((cents + 0) / 100);
}

// Ratios (savings rate, goal progress) are relations, not money. Display-only
// rounding to whole percent.
const PERCENT: Record<Lang, Intl.NumberFormat> = {
  de: new Intl.NumberFormat("de-DE", { style: "percent", maximumFractionDigits: 0 }),
  en: new Intl.NumberFormat("en-GB", { style: "percent", maximumFractionDigits: 0 }),
};

export function formatPercent(ratio: number, lang: Lang = "de"): string {
  return PERCENT[lang].format(ratio);
}

// Savings rate is a ratio (0.183…); null (no income) renders as an em dash.
export function formatSavingsRate(rate: number | null, lang: Lang = "de"): string {
  return rate === null ? "—" : formatPercent(rate, lang);
}

/** CSS class for coloring an amount by sign; zero stays neutral. */
export function amountClass(cents: number): string {
  return cents < 0 ? "neg" : cents > 0 ? "pos" : "";
}

// Compact axis labels for charts, e.g. "1,2 T€" / "€1.2k". Display only — never
// feed the result back into any calculation; exact values use formatCents.
const AXIS_NUMBER: Record<Lang, Intl.NumberFormat> = {
  de: new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 }),
  en: new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 }),
};

export function formatCentsAxis(cents: number, lang: Lang = "de"): string {
  const euros = cents / 100;
  if (lang === "de") {
    if (Math.abs(euros) >= 1000) {
      return `${AXIS_NUMBER.de.format(euros / 1000)} T€`;
    }
    return `${AXIS_NUMBER.de.format(euros)} €`;
  }
  // English puts the symbol in front, so the minus has to move out ahead of it:
  // "-€2.5k", not "€-2.5k". Magnitude and sign are handled separately for that.
  const sign = euros < 0 ? "-" : "";
  const abs = Math.abs(euros);
  if (abs >= 1000) {
    return `${sign}€${AXIS_NUMBER.en.format(abs / 1000)}k`;
  }
  return `${sign}€${AXIS_NUMBER.en.format(abs)}`;
}
