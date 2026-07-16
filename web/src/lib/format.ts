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

// Savings rate is a ratio (0.183…), not money. Display-only rounding to whole
// percent; null (no income) renders as an em dash.
const PERCENT = new Intl.NumberFormat("de-DE", {
  style: "percent",
  maximumFractionDigits: 0,
});

export function formatSavingsRate(rate: number | null): string {
  return rate === null ? "—" : PERCENT.format(rate);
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
