// Typed client for the server API (contract: docs/api.md).
// All paths are relative; the Vite dev proxy forwards /api to the server.

export type AccountType = "giro" | "depot" | "cash";
export type CategoryKind = "income" | "expense" | "transfer";
export type RuleField = "counterparty" | "purpose" | "both";

export interface Account {
  id: number;
  name: string;
  type: AccountType;
  iban: string | null;
}

export interface Category {
  id: number;
  name: string;
  parent_id: number | null;
  kind: CategoryKind;
}

export interface Transaction {
  id: number;
  account_id: number;
  booking_date: string; // "YYYY-MM-DD"
  value_date: string | null;
  amount_cents: number; // integer, negative = expense
  currency: string;
  counterparty: string | null;
  purpose: string | null;
  category_id: number | null;
  category_name: string | null;
  source_file: string | null;
  created_at: string;
}

export interface Rule {
  id: number;
  priority: number;
  field: RuleField;
  pattern: string;
  category_id: number;
  category_name: string;
  active: number;
}

export interface ImportPresetInfo {
  id: string;
  label: string;
}

export interface ImportSummary {
  imported: number;
  duplicates: number;
  errors: Array<{ line: number; message: string }>;
  autoCategorized: number;
  uncategorized: number;
}

interface ApiError {
  error: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new Error("Server nicht erreichbar — läuft `npm run dev`?");
  }
  if (!res.ok) {
    let message = `Fehler ${res.status}`;
    try {
      const body = (await res.json()) as ApiError;
      if (typeof body.error === "string" && body.error.length > 0) {
        message = body.error;
      }
    } catch {
      // keep generic message
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export function getAccounts(): Promise<Account[]> {
  return request<Account[]>("/api/accounts");
}

export function getCategories(): Promise<Category[]> {
  return request<Category[]>("/api/categories");
}

export function getImportPresets(): Promise<ImportPresetInfo[]> {
  return request<ImportPresetInfo[]>("/api/import/presets");
}

export function postImport(
  file: File,
  accountId: number,
  presetId: string,
): Promise<ImportSummary> {
  const form = new FormData();
  form.append("file", file);
  form.append("accountId", String(accountId));
  form.append("presetId", presetId);
  return request<ImportSummary>("/api/import", { method: "POST", body: form });
}

export function getTransactions(params: {
  month?: string;
  uncategorized?: boolean;
}): Promise<Transaction[]> {
  const search = new URLSearchParams();
  if (params.month !== undefined) search.set("month", params.month);
  if (params.uncategorized) search.set("uncategorized", "true");
  const qs = search.toString();
  return request<Transaction[]>(`/api/transactions${qs ? `?${qs}` : ""}`);
}

export function patchTransactionCategory(
  id: number,
  categoryId: number | null,
): Promise<Transaction> {
  return request<Transaction>(`/api/transactions/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ categoryId }),
  });
}

export function postRule(input: {
  field: RuleField;
  pattern: string;
  categoryId: number;
}): Promise<{ rule: Rule; applied: number }> {
  return request<{ rule: Rule; applied: number }>("/api/rules", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}
