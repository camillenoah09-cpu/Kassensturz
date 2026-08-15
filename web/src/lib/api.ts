// Typed client for the server API (contract: docs/api.md).
// All paths are relative; the Vite dev proxy forwards /api to the server.

import { MESSAGES, isLang, type Lang } from "../i18n/messages";

// The two errors this module raises itself are UI text, but this is a plain
// module — no hooks, no context. So the active language is mirrored here and
// kept in sync by LanguageProvider (i18n/context.tsx). Module-level state is
// justified by there being exactly one language per document; every OTHER
// message a caller sees is the server's own `error` field and is not touched.
let apiLang: Lang = "de";

export function setApiLanguage(lang: Lang): void {
  apiLang = lang;
}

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

// --- Savings goals (Phase 3, docs/api.md) -----------------------------------
// Sign exception, deliberate: unlike /api/summary/*, all goal amounts are
// POSITIVE. A goal is an amount, not a movement.

export interface Allocation {
  id: number;
  month: string; // "YYYY-MM"
  amount_cents: number; // integer > 0 — 0 does not exist, it deletes the row
}

/** Raw row — returned by POST and PATCH (no derived fields: those need currentMonth). */
export interface Goal {
  id: number;
  name: string;
  target_cents: number; // integer > 0
  target_date: string | null; // "YYYY-MM-DD", null = no deadline
  created_at: string;
}

/** Computed view — returned by GET /api/goals. The server computes, the UI shows. */
export interface GoalView extends Goal {
  saved_cents: number;
  remaining_cents: number; // max(0, target - saved) — never negative
  months_remaining: number | null; // null without target_date; negative = overdue
  required_monthly_cents: number | null; // null without date or months <= 0; 0 = reached
  overdue: boolean;
  progress: number; // ratio saved/target, may exceed 1
  allocations: Allocation[]; // descending by month
}

// --- Agent (Phase 5, docs/api.md) -------------------------------------------
// Amounts follow the summary convention again: signed integer cents, negative
// = expense. `*_monthly_cents` are the exception and always positive — they are
// rates to put aside, not movements (same reasoning as the goal amounts above).

export interface AgentContextPreview {
  schema_version: number;
  month: string;
  currency: string;
  privacy_note: string;
  totals: {
    income_cents: number;
    expense_cents: number;
    transfer_cents: number;
    uncategorized_cents: number;
    uncategorized_count: number;
    saldo_cents: number;
    savings_rate: number | null;
  };
  categories: Array<{ name: string; kind: CategoryKind | null; sum_cents: number; count: number }>;
  trend: Array<{ month: string; income_cents: number; expense_cents: number; saldo_cents: number }>;
  /** Bookings the bank left without a counterparty — an aggregate, not a merchant. */
  unnamed_outflow: { sum_cents: number; count: number };
  top_counterparties: Array<{ name: string; sum_cents: number; count: number }>;
  recurring: Array<{
    name: string;
    months_seen: number;
    typical_cents: number;
    latest_cents: number;
    first_month: string;
    last_month: string;
  }>;
  goals: Array<{
    id: number;
    name: string;
    target_cents: number;
    target_date: string | null;
    saved_cents: number;
    remaining_cents: number;
    months_remaining: number | null;
    required_monthly_cents: number | null;
  }>;
}

export interface MonthReportBody {
  headline: string;
  findings: Array<{
    title: string;
    detail: string;
    amount_cents: number | null;
    category: string | null;
  }>;
  watch: Array<{ title: string; detail: string }>;
  suggestions: Array<{ title: string; detail: string; monthly_cents: number | null }>;
}

export interface GoalPlanBody {
  headline: string;
  assessment: string;
  feasible: boolean;
  suggested_monthly_cents: number | null;
  sources: Array<{ category: string; monthly_cents: number; rationale: string }>;
  tips: Array<{ title: string; detail: string }>;
  risks: string[];
}

interface AgentReportBase {
  id: number;
  subject: string;
  context_month: string;
  model: string;
  /** Estimated equivalent cost in millionths of a USD — not a bill (subscription). */
  cost_usd_micros: number;
  created_at: string;
  goal_name: string | null;
}

export interface MonthAgentReport extends AgentReportBase {
  kind: "month";
  body: MonthReportBody;
}

export interface GoalAgentReport extends AgentReportBase {
  kind: "goal";
  body: GoalPlanBody;
}

export type AgentReport = MonthAgentReport | GoalAgentReport;

interface ApiError {
  error: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new Error(MESSAGES[apiLang].api.unreachable);
  }
  if (!res.ok) {
    let message = MESSAGES[apiLang].api.httpError(res.status);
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

// --- app config (Phase 7) ---------------------------------------------------

export interface AppConfig {
  defaultLang: Lang;
}

/**
 * Server-side display defaults. Read once at startup, before the first render
 * (main.tsx), so the public demo can open in English without a German flash.
 * Falls back to German on any failure — a config hiccup must never keep the app
 * from starting.
 */
export async function getConfig(): Promise<AppConfig> {
  try {
    const raw = await request<{ defaultLang?: unknown }>("/api/config", {
      // The only request the app WAITS for before rendering anything, so it
      // gets a deadline the other calls don't need: a hanging (not refused)
      // connection would otherwise leave the visitor on a blank page instead
      // of a German one.
      signal: AbortSignal.timeout(2000),
    });
    return { defaultLang: isLang(raw.defaultLang) ? raw.defaultLang : "de" };
  } catch {
    return { defaultLang: "de" };
  }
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

// --- Savings goals (Phase 3) -------------------------------------------------

/**
 * `currentMonth` is mandatory: the server has no timezone-safe "today", the UI
 * does. All remaining-month fields are relative to it (docs/api.md).
 */
export function getGoals(currentMonth: string): Promise<GoalView[]> {
  const search = new URLSearchParams({ currentMonth });
  return request<GoalView[]>(`/api/goals?${search.toString()}`);
}

export function createGoal(input: {
  name: string;
  targetCents: number;
  targetDate?: string | null;
}): Promise<Goal> {
  return request<Goal>("/api/goals", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

/**
 * Partial update — only the keys present change. `targetDate: null` CLEARS the
 * date, omitting the key leaves it alone; hence the explicit optional key
 * rather than a plain Partial<Goal>.
 */
export function patchGoal(
  id: number,
  input: { name?: string; targetCents?: number; targetDate?: string | null },
): Promise<Goal> {
  return request<Goal>(`/api/goals/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function deleteGoal(id: number): Promise<{ deleted: true }> {
  return request<{ deleted: true }>(`/api/goals/${id}`, { method: "DELETE" });
}

/**
 * Upsert of one month's allocation. `amountCents: 0` deletes it and answers
 * `{ allocation: null }` — "no allocation" has exactly one representation.
 */
export function putAllocation(
  goalId: number,
  month: string,
  amountCents: number,
): Promise<{ allocation: Allocation | null }> {
  return request<{ allocation: Allocation | null }>(
    `/api/goals/${goalId}/allocations/${month}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amountCents }),
    },
  );
}

// --- Agent (Phase 5) --------------------------------------------------------

/** Which model the agent is pinned to — for display, makes no model call. */
export function getAgentStatus(): Promise<{ model: string }> {
  return request<{ model: string }>("/api/agent/status");
}

/**
 * Exactly what would be sent for this month. Free and read-only — this is the
 * preview that lets Noah check the privacy boundary BEFORE anything is sent.
 */
export function getAgentContext(month: string): Promise<AgentContextPreview> {
  return request<AgentContextPreview>(
    `/api/agent/context?month=${encodeURIComponent(month)}`,
  );
}

/** Cached reports for a month. Never triggers a generation. */
export function getAgentReports(currentMonth: string): Promise<AgentReport[]> {
  return request<AgentReport[]>(
    `/api/agent/reports?currentMonth=${encodeURIComponent(currentMonth)}`,
  );
}

/** What was actually sent for an existing report — the audit trail. */
export function getAgentReportContext(id: number): Promise<AgentContextPreview> {
  return request<AgentContextPreview>(`/api/agent/reports/${id}/context`);
}

/**
 * Generate (or regenerate) a report. This is the one call that costs quota,
 * so it only ever runs from an explicit click.
 */
export function createAgentReport(
  input:
    | { kind: "month"; currentMonth: string }
    | { kind: "goal"; goalId: number; currentMonth: string },
): Promise<AgentReport> {
  return request<AgentReport>("/api/agent/reports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}
