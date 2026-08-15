/**
 * Display-only translation of account names — same rule and same reasoning as
 * i18n/categories.ts: `accounts.name` is user data, so it is translated when
 * rendered and never rewritten in the database.
 *
 * Only the default account from migration 002 is known here. Accounts Noah
 * created himself ("Kreditkarte VR-Bank") fall through unchanged, because for
 * them no English name exists and inventing one would make the dropdown
 * disagree with the database.
 */

import type { Lang } from "./messages";

const EN_BY_DE: Record<string, string> = {
  Girokonto: "Current account",
};

/** German name from the DB → the name to show, for the active language. */
export function accountLabel(name: string, lang: Lang): string {
  if (lang === "de") return name;
  return EN_BY_DE[name] ?? name;
}
