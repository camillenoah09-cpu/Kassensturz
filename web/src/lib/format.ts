// The one and only money formatter. Amounts arrive as integer cents from the
// API; the division by 100 happens only here, for display. Never do math with
// the formatted result.
const EUR = new Intl.NumberFormat("de-DE", {
  style: "currency",
  currency: "EUR",
});

export function formatCents(cents: number): string {
  // `+ 0` folds negative zero (e.g. a negated zero expense sum) into plain 0 —
  // otherwise Intl would render "-0,00 €" for empty months.
  return EUR.format((cents + 0) / 100);
}

// The same de-DE amount WITHOUT the currency symbol ("1.200,00") — for
// prefilling an <input> that parseEuroToCents reads back. Intl formats, we
// don't: no toFixed, no hand-rolled decimal string. Display/input only.
const EUR_PLAIN = new Intl.NumberFormat("de-DE", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function centsToInput(cents: number): string {
  return EUR_PLAIN.format((cents + 0) / 100);
}

// Ratios (savings rate, goal progress) are relations, not money. Display-only
// rounding to whole percent.
const PERCENT = new Intl.NumberFormat("de-DE", {
  style: "percent",
  maximumFractionDigits: 0,
});

export function formatPercent(ratio: number): string {
  return PERCENT.format(ratio);
}

// Savings rate is a ratio (0.183…); null (no income) renders as an em dash.
export function formatSavingsRate(rate: number | null): string {
  return rate === null ? "—" : formatPercent(rate);
}

/** CSS class for coloring an amount by sign; zero stays neutral. */
export function amountClass(cents: number): string {
  return cents < 0 ? "neg" : cents > 0 ? "pos" : "";
}

// Compact axis labels for charts, e.g. "1,2 T€". Display only — never feed
// the result back into any calculation; exact values use formatCents.
const AXIS_NUMBER = new Intl.NumberFormat("de-DE", {
  maximumFractionDigits: 1,
});

export function formatCentsAxis(cents: number): string {
  const euros = cents / 100;
  if (Math.abs(euros) >= 1000) {
    return `${AXIS_NUMBER.format(euros / 1000)} T€`;
  }
  return `${AXIS_NUMBER.format(euros)} €`;
}
