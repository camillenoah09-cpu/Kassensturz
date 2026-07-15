// The one and only money formatter. Amounts arrive as integer cents from the
// API; the division by 100 happens only here, for display. Never do math with
// the formatted result.
const EUR = new Intl.NumberFormat("de-DE", {
  style: "currency",
  currency: "EUR",
});

export function formatCents(cents: number): string {
  return EUR.format(cents / 100);
}
