/**
 * Display-only English labels for import presets.
 *
 * Preset labels come from the server (GET /api/import/presets) and are mostly
 * untranslatable on purpose: "Sparkasse", "ING" and "VR-Bank / Volksbank" are
 * the names of real German banks, and the column list in the generic preset
 * ("Buchungstag;Wertstellung;Betrag;…") is not prose but the literal CSV header
 * the parser matches. Translating that list would describe a file that does not
 * exist and send someone hunting for an "Amount" column their bank never wrote.
 *
 * So exactly one word is worth translating — "Generisch" — and everything else
 * falls through unchanged.
 */

import type { Lang } from "./messages";

const EN_BY_ID: Record<string, string> = {
  generic: "Generic (Buchungstag;Wertstellung;Betrag;Empfänger;Verwendungszweck)",
};

/** Server-supplied preset label → the label to show, for the active language. */
export function presetLabel(id: string, serverLabel: string, lang: Lang): string {
  if (lang === "de") return serverLabel;
  return EN_BY_ID[id] ?? serverLabel;
}
