import { useEffect, useRef, useState } from "react";
import type {
  Account,
  AccountType,
  ImportPresetInfo,
  ImportSummary,
} from "../lib/api";
import {
  createAccount,
  getAccounts,
  getImportPresets,
  postImport,
} from "../lib/api";

interface Props {
  onDataChanged: () => void;
}

const ACCOUNT_TYPES: AccountType[] = ["giro", "depot", "cash", "credit"];

const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  giro: "Girokonto",
  depot: "Depot",
  cash: "Bargeld",
  credit: "Kreditkarte",
};

export function ImportView({ onDataChanged }: Props) {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [presets, setPresets] = useState<ImportPresetInfo[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [accountId, setAccountId] = useState<string>("");
  const [presetId, setPresetId] = useState<string>("");
  const [file, setFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [showAccountForm, setShowAccountForm] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  // Unmount guard for callbacks outside effects (handleAccountCreated):
  // they set state after an await and must not do so once unmounted.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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

  // After creating an account: reload the list (fresh server order) and
  // preselect the new account. If the reload fails, fall back to appending
  // the created account so it is usable either way.
  async function handleAccountCreated(created: Account) {
    setShowAccountForm(false);
    setAccountId(String(created.id));
    try {
      const fresh = await getAccounts();
      if (!mountedRef.current) return;
      setAccounts(fresh);
    } catch {
      if (!mountedRef.current) return;
      setAccounts((prev) => (prev ? [...prev, created] : [created]));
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
    // Empty DB is not a dead end anymore: offer account creation right here.
    return (
      <section>
        <h2>Import</h2>
        <div className="card">
          <p className="state">
            Kein Konto vorhanden — lege zuerst ein Konto an, dann kann
            importiert werden.
          </p>
          <NewAccountForm
            onCreated={(a) => void handleAccountCreated(a)}
            onCancel={null}
          />
        </div>
      </section>
    );
  }

  if (presets.length === 0) {
    return (
      <section>
        <h2>Import</h2>
        <div className="card">
          <p className="state">
            Kein Import-Preset vorhanden — ohne Preset kann keine CSV-Datei
            gelesen werden. Bitte Server-Konfiguration prüfen.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section>
      <h2>CSV-Import</h2>
      <div className="card">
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
            <button
              type="button"
              className="link"
              aria-expanded={showAccountForm}
              onClick={() => setShowAccountForm((v) => !v)}
            >
              Neues Konto
            </button>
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
              className="btn-primary"
              disabled={submitting || !file || accountId === "" || presetId === ""}
            >
              {submitting ? "Importiere …" : "Importieren"}
            </button>
          </div>
        </form>

        {showAccountForm && (
          <NewAccountForm
            onCreated={(a) => void handleAccountCreated(a)}
            onCancel={() => setShowAccountForm(false)}
          />
        )}

        {submitError && (
          <p className="state error">Import fehlgeschlagen: {submitError}</p>
        )}
      </div>

      {summary && (
        <div className="card summary">
          <h3 className="card-title">Zusammenfassung</h3>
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
                Hinweis: Die Presets Sparkasse und ING basieren auf
                unverifizierten Annahmen — bei „Kopfzeile nicht gefunden“
                bitte anonymisierte Beispielzeilen liefern. VR-Bank ist gegen
                einen echten Export verifiziert.
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * Compact inline form to create an account. Lives OUTSIDE the import <form>
 * (nested forms are invalid HTML). Owns its field/busy/error state; the
 * parent reloads the account list via onCreated.
 */
function NewAccountForm({
  onCreated,
  onCancel,
}: {
  onCreated: (account: Account) => void;
  onCancel: (() => void) | null;
}) {
  const [name, setName] = useState("");
  const [type, setType] = useState<AccountType>("giro");
  const [iban, setIban] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed === "") return;
    setBusy(true);
    setError(null);
    try {
      const ibanTrimmed = iban.trim();
      const created = await createAccount({
        name: trimmed,
        type,
        ...(ibanTrimmed !== "" ? { iban: ibanTrimmed } : {}),
      });
      onCreated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unbekannter Fehler");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="inline-form" onSubmit={handleSubmit}>
      <div className="form-row">
        <div>
          <label htmlFor="new-account-name">Name</label>
          <input
            id="new-account-name"
            type="text"
            autoFocus
            size={22}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="z. B. Kreditkarte VR-Bank"
          />
        </div>
        <div>
          <label htmlFor="new-account-type">Typ</label>
          <select
            id="new-account-type"
            value={type}
            onChange={(e) => setType(e.target.value as AccountType)}
          >
            {ACCOUNT_TYPES.map((t) => (
              <option key={t} value={t}>
                {ACCOUNT_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="new-account-iban">IBAN (optional)</label>
          <input
            id="new-account-iban"
            type="text"
            size={26}
            value={iban}
            onChange={(e) => setIban(e.target.value)}
          />
        </div>
        <button
          type="submit"
          className="btn-primary"
          disabled={busy || name.trim() === ""}
        >
          {busy ? "Lege an …" : "Konto anlegen"}
        </button>
        {onCancel && (
          <button type="button" className="link" onClick={onCancel}>
            Abbrechen
          </button>
        )}
      </div>
      {error && <p className="state error">Fehler: {error}</p>}
    </form>
  );
}
