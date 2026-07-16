// Typed client for the server API (contract: docs/api.md).
// All paths are relative; the Vite dev proxy forwards /api to the server.

export type AccountType = "giro" | "depot" | "cash" | "credit";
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

// --- Aggregation types (Phase 2, docs/api.md) ------------------------------
// Sign convention: sums keep transaction signs. expense_cents is NEGATIVE;
// the UI applies Math.abs for display. savings_rate is a ratio, not money.

export interface MonthTotals {
  month: string; // "YYYY-MM"
  income_cents: number; // >= 0
  expense_cents: number; // <= 0 (negative)
  saldo_cents: number; // income_cents + expense_cents
}

export interface CategorySum {
  categoryId: number | null; // null = uncategorized
  name: string; // "Unkategorisiert" when categoryId is null
  kind: CategoryKind | null; // null only for the uncategorized entry
  sumCents: number; // signed
  count: number;
}

export interface MonthSummary {
  month: string;
  income_cents: number;
  expense_cents: number; // negative
  transfer_cents: number; // separate, not part of saldo
  uncategorized_cents: number; // separate, in none of the three sums
  uncategorized_count: number;
  saldo_cents: number;
  savings_rate: number | null; // ratio; null when income <= 0
  byCategory: CategorySum[]; // descending by |sumCents|
}

export interface CategorySeries {
  categoryId: number;
  name: string;
  kind: CategoryKind;
  months: Array<{ month: string; sumCents: number }>; // gapless from..to
}

export interface YearSummary {
  year: string; // "YYYY"
  months: MonthTotals[]; // exactly 12 entries (Jan–Dec)
  income_cents: number;
  expense_cents: number; // negative
  saldo_cents: number;
  savings_rate: number | null;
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

export function createAccount(input: {
  name: string;
  type: AccountType;
  iban?: string;
}): Promise<Account> {
  return request<Account>("/api/accounts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function getCategories(): Promise<Category[]> {
  return request<Category[]>("/api/categories");
}

export function createCategory(input: {
  name: string;
  kind: CategoryKind;
}): Promise<Category> {
  return request<Category>("/api/categories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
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

// --- Aggregation endpoints (Phase 2) ----------------------------------------

export function getMonthSummary(month: string): Promise<MonthSummary> {
  const search = new URLSearchParams({ month });
  return request<MonthSummary>(`/api/summary/month?${search.toString()}`);
}

export function getMonthsSummary(
  from: string,
  to: string,
): Promise<MonthTotals[]> {
  const search = new URLSearchParams({ from, to });
  return request<MonthTotals[]>(`/api/summary/months?${search.toString()}`);
}

export function getCategorySeries(
  from: string,
  to: string,
  kind: CategoryKind = "expense",
): Promise<CategorySeries[]> {
  const search = new URLSearchParams({ from, to, kind });
  return request<CategorySeries[]>(
    `/api/summary/categories?${search.toString()}`,
  );
}

export function getYearSummary(year: string): Promise<YearSummary> {
  const search = new URLSearchParams({ year });
  return request<YearSummary>(`/api/summary/year?${search.toString()}`);
}
