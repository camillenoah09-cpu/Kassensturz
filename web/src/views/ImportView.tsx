import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/context";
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

export function ImportView({ onDataChanged }: Props) {
  const { m, fmt } = useI18n();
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
          setLoadError(err instanceof Error ? err.message : m.common.unknownError);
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
      setSubmitError(err instanceof Error ? err.message : m.common.unknownError);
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
        <h2>{m.import.title}</h2>
        <p className="state error">{m.common.loadError(loadError)}</p>
      </section>
    );
  }

  if (accounts === null || presets === null) {
    return (
      <section>
        <h2>{m.import.title}</h2>
        <p className="state">{m.import.loading}</p>
      </section>
    );
  }

  if (accounts.length === 0) {
    // Empty DB is not a dead end anymore: offer account creation right here.
    return (
      <section>
        <h2>{m.import.title}</h2>
        <div className="card">
          <p className="state">{m.import.noAccount}</p>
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
        <h2>{m.import.title}</h2>
        <div className="card">
          <p className="state">{m.import.noPreset}</p>
        </div>
      </section>
    );
  }

  return (
    <section>
      <h2>{m.import.csvTitle}</h2>
      <div className="card">
        <form onSubmit={handleSubmit}>
          <div className="form-row">
            <div>
              <label htmlFor="import-account">{m.import.account}</label>
              <select
                id="import-account"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {fmt.account(a.name)}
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
              {m.import.newAccount}
            </button>
            <div>
              <label htmlFor="import-preset">{m.import.preset}</label>
              <select
                id="import-preset"
                value={presetId}
                onChange={(e) => setPresetId(e.target.value)}
              >
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {fmt.preset(p.id, p.label)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="import-file">{m.import.csvFile}</label>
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
              {submitting ? m.import.submitting : m.import.submit}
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
          <p className="state error">{m.import.failed(submitError)}</p>
        )}
      </div>

      {summary && (
        <div className="card summary">
          <h3 className="card-title">{m.import.summary}</h3>
          <dl>
            <dt>{m.import.imported}</dt>
            <dd>{summary.imported}</dd>
            <dt>{m.import.duplicates}</dt>
            <dd>{summary.duplicates}</dd>
            <dt>{m.import.autoCategorized}</dt>
            <dd>{summary.autoCategorized}</dd>
            <dt>{m.import.uncategorized}</dt>
            <dd>{summary.uncategorized}</dd>
            <dt>{m.import.errorRows}</dt>
            <dd>{summary.errors.length}</dd>
          </dl>
          {summary.errors.length > 0 && (
            <>
              <ul className="errors">
                {summary.errors.map((err, i) => (
                  <li key={i}>{m.import.errorLine(err.line, err.message)}</li>
                ))}
              </ul>
              <p className="hint">{m.import.presetHint}</p>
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
  const { m } = useI18n();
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
      setError(err instanceof Error ? err.message : m.common.unknownError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="inline-form" onSubmit={handleSubmit}>
      <div className="form-row">
        <div>
          <label htmlFor="new-account-name">{m.common.name}</label>
          <input
            id="new-account-name"
            type="text"
            autoFocus
            size={22}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={m.import.accountNamePlaceholder}
          />
        </div>
        <div>
          <label htmlFor="new-account-type">{m.import.accountKind}</label>
          <select
            id="new-account-type"
            value={type}
            onChange={(e) => setType(e.target.value as AccountType)}
          >
            {ACCOUNT_TYPES.map((t) => (
              <option key={t} value={t}>
                {m.accountType[t]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="new-account-iban">{m.import.iban}</label>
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
          {busy ? m.common.creating : m.import.createAccount}
        </button>
        {onCancel && (
          <button type="button" className="link" onClick={onCancel}>
            {m.common.cancel}
          </button>
        )}
      </div>
      {error && <p className="state error">{m.common.error(error)}</p>}
    </form>
  );
}
