/**
 * Display-only translation of category names.
 *
 * Category names live in the database as German strings — they are user data
 * (Noah renames and adds his own), and the seed set from migration 002 is
 * already in his real DB. Renaming rows for the English UI would rewrite that
 * data, break his categorization rules, and change what the agent context
 * reports; so this is a lookup at render time and nothing else. The stored name
 * never changes, and the API contract is untouched.
 *
 * Consequence, deliberate: only the seeded defaults translate. A custom
 * category ("Kreditkarte (Aufladung)") falls through unchanged, which is the
 * honest outcome — inventing an English name for a row that does not have one
 * would make the UI disagree with the database.
 */

import type { Lang } from "./messages";

const EN_BY_DE: Record<string, string> = {
  "Miete/Wohnen": "Rent & housing",
  Lebensmittel: "Groceries",
  Mobilität: "Transport",
  Abos: "Subscriptions",
  Freizeit: "Leisure",
  Sonstiges: "Other",
  "Gehalt/Minijob": "Salary & part-time",
  Nachhilfe: "Tutoring",
  "Sparen/Depot": "Savings & investments",
  // Not a row in `categories`: the server labels the categoryId-null bucket
  // with this literal (server/src/summary.ts, agent/context.ts).
  Unkategorisiert: "Uncategorized",
};

/** German name from the DB → the name to show, for the active language. */
export function categoryLabel(name: string, lang: Lang): string {
  if (lang === "de") return name;
  return EN_BY_DE[name] ?? name;
}
