/**
 * The UI language the deployment starts in (phase 7).
 *
 * One source of truth for two very different consumers: GET /api/config, which
 * tells the frontend which catalog to open with, and the demo seed, which
 * writes its fake bookings and hand-authored reports in that same language. If
 * those two ever disagreed, the portfolio demo would open in English and be
 * full of German counterparty names.
 */

export type UiLang = "de" | "en";

const SUPPORTED = new Set<string>(["de", "en"]);

/**
 * Reads KASSENSTURZ_DEFAULT_LANG. Set to "en" only in the public deploy
 * (docs/deploy.md); Noah's Mac never sets it and therefore stays German.
 * An unset, empty or unrecognised value falls back to German rather than
 * failing — a configuration typo must not take the app down.
 *
 * Read on each call, not cached at import time: that keeps it testable and
 * costs nothing at this frequency.
 */
export function resolveDefaultLang(): UiLang {
  const raw = process.env.KASSENSTURZ_DEFAULT_LANG?.trim().toLowerCase();
  return raw !== undefined && SUPPORTED.has(raw) ? (raw as UiLang) : "de";
}
