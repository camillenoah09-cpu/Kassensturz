import { useEffect, useRef, useState } from "react";
import type { Account, ImportPresetInfo, ImportSummary } from "../lib/api";
import { getAccounts, getImportPresets, postImport } from "../lib/api";

interface Props {
  onDataChanged: () => void;
}

export function ImportView({ onDataChanged }: Props) {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [presets, setPresets] = useState<ImportPresetInfo[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [accountId, setAccountId] = useState<string>("");
  const [presetId, setPresetId] = useState<string>("");
  const [file, setFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [acc, pre] = await Promise.all([
          getAccounts(),
          getImportPresets(),
        ]);
        if (cancelled) return;
        setAccounts(acc);
        setPresets(pre);
        if (acc[0]) setAccountId(String(acc[0].id));
        if (pre[0]) setPresetId(pre[0].id);
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Unbekannter Fehler");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!file || accountId === "" || presetId === "") return;
    setSubmitting(true);
    setSubmitError(null);
    setSummary(null);
    try {
      const result = await postImport(file, Number(accountId), presetId);
      setSummary(result);
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      onDataChanged();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Unbekannter Fehler");
    } finally {
      setSubmitting(false);
    }
  }

  if (loadError) {
    return (
      <section>
        <h2>Import</h2>
        <p className="state error">Fehler beim Laden: {loadError}</p>
      </section>
    );
  }

  if (accounts === null || presets === null) {
    return (
      <section>
        <h2>Import</h2>
        <p className="state">Lade Konten und Presets …</p>
      </section>
    );
  }

  if (accounts.length === 0) {
    return (
      <section>
        <h2>Import</h2>
        <p className="state">
          Kein Konto vorhanden — die Datenbank scheint leer zu sein. Bitte
          Server-Seed prüfen.
        </p>
      </section>
    );
  }

  if (presets.length === 0) {
    return (
      <section>
        <h2>Import</h2>
        <p className="state">
          Kein Import-Preset vorhanden — ohne Preset kann keine CSV-Datei
          gelesen werden. Bitte Server-Konfiguration prüfen.
        </p>
      </section>
    );
  }

  return (
    <section>
      <h2>CSV-Import</h2>
      <form onSubmit={handleSubmit}>
        <div className="form-row">
          <div>
            <label htmlFor="import-account">Konto</label>
            <select
              id="import-account"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="import-preset">Preset</label>
            <select
              id="import-preset"
              value={presetId}
              onChange={(e) => setPresetId(e.target.value)}
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="import-file">CSV-Datei</label>
            <input
              id="import-file"
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </div>
          <button
            type="submit"
            className="action"
            disabled={submitting || !file || accountId === "" || presetId === ""}
          >
            {submitting ? "Importiere …" : "Importieren"}
          </button>
        </div>
      </form>

      {submitError && (
        <p className="state error">Import fehlgeschlagen: {submitError}</p>
      )}

      {summary && (
        <div className="summary">
          <dl>
            <dt>Importiert</dt>
            <dd>{summary.imported}</dd>
            <dt>Duplikate übersprungen</dt>
            <dd>{summary.duplicates}</dd>
            <dt>Automatisch kategorisiert</dt>
            <dd>{summary.autoCategorized}</dd>
            <dt>Unkategorisiert</dt>
            <dd>{summary.uncategorized}</dd>
            <dt>Fehlerhafte Zeilen</dt>
            <dd>{summary.errors.length}</dd>
          </dl>
          {summary.errors.length > 0 && (
            <>
              <ul className="errors">
                {summary.errors.map((err, i) => (
                  <li key={i}>
                    Zeile {err.line}: {err.message}
                  </li>
                ))}
              </ul>
              <p className="hint">
                Hinweis: Die Bank-Presets basieren auf Annahmen ohne echtes
                Beispiel-CSV. Bei „Kopfzeile nicht gefunden" ein anderes Preset
                probieren.
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}
