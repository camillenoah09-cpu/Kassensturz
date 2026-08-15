import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { LanguageProvider, readStoredLang } from "./i18n/context";
import type { Lang } from "./i18n/messages";
import { getConfig } from "./lib/api";
import "./tokens.css";
import "./styles.css";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Missing #root element");
}

/**
 * A stored choice wins and costs no request; only a first-time visitor waits for
 * the server default (one tiny GET that never rejects — it falls back to German
 * itself). Resolved BEFORE the first render on purpose: rendering German first
 * and correcting it in an effect would show the demo's English visitors a flash
 * of the wrong language on every load.
 */
async function resolveInitialLang(): Promise<Lang> {
  const stored = readStoredLang();
  if (stored !== null) return stored;
  const { defaultLang } = await getConfig();
  return defaultLang;
}

void resolveInitialLang().then((lang) => {
  createRoot(rootEl).render(
    <StrictMode>
      <LanguageProvider initialLang={lang}>
        <App />
      </LanguageProvider>
    </StrictMode>,
  );
});
