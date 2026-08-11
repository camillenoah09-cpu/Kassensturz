/**
 * Output contract for the agent (phase 5).
 *
 * Two halves that must stay in sync:
 *   1. JSON Schemas handed to the model via `outputFormat`, so it returns
 *      fields instead of prose — the dashboard law is "Zahlen zuerst", and a
 *      wall of text would be the one place in this app where prose replaces
 *      numbers (decisions.md 2026-08-10).
 *   2. Hand-written validators. The SDK types `structured_output` as `unknown`,
 *      and a schema is an instruction to the model, not a guarantee from it.
 *      Nothing reaches the database before passing these — the same reflex as
 *      validating CSV rows rather than trusting the bank's header.
 *
 * Validators are hand-rolled rather than pulled from a schema library: the
 * server has exactly two runtime dependencies today, and these shapes are
 * small enough that a dependency would cost more than it saves.
 *
 * Amounts stay integer cents; `null` means "no number applies here", never 0.
 */

/** Nullable integer, spelled with anyOf — the widely supported form. */
const NULLABLE_INT = { anyOf: [{ type: "integer" }, { type: "null" }] };
const NULLABLE_STR = { anyOf: [{ type: "string" }, { type: "null" }] };

export const MONTH_REPORT_SCHEMA = {
  type: "object",
  properties: {
    headline: { type: "string" },
    findings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          detail: { type: "string" },
          amount_cents: NULLABLE_INT,
          category: NULLABLE_STR,
        },
        required: ["title", "detail", "amount_cents", "category"],
        additionalProperties: false,
      },
    },
    watch: {
      type: "array",
      items: {
        type: "object",
        properties: { title: { type: "string" }, detail: { type: "string" } },
        required: ["title", "detail"],
        additionalProperties: false,
      },
    },
    suggestions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          detail: { type: "string" },
          monthly_cents: NULLABLE_INT,
        },
        required: ["title", "detail", "monthly_cents"],
        additionalProperties: false,
      },
    },
  },
  required: ["headline", "findings", "watch", "suggestions"],
  additionalProperties: false,
} as const;

export const GOAL_PLAN_SCHEMA = {
  type: "object",
  properties: {
    headline: { type: "string" },
    assessment: { type: "string" },
    feasible: { type: "boolean" },
    suggested_monthly_cents: NULLABLE_INT,
    sources: {
      type: "array",
      items: {
        type: "object",
        properties: {
          category: { type: "string" },
          monthly_cents: { type: "integer" },
          rationale: { type: "string" },
        },
        required: ["category", "monthly_cents", "rationale"],
        additionalProperties: false,
      },
    },
    tips: {
      type: "array",
      items: {
        type: "object",
        properties: { title: { type: "string" }, detail: { type: "string" } },
        required: ["title", "detail"],
        additionalProperties: false,
      },
    },
    risks: { type: "array", items: { type: "string" } },
  },
  required: [
    "headline",
    "assessment",
    "feasible",
    "suggested_monthly_cents",
    "sources",
    "tips",
    "risks",
  ],
  additionalProperties: false,
} as const;

export interface MonthReport {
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

export interface GoalPlan {
  headline: string;
  assessment: string;
  feasible: boolean;
  suggested_monthly_cents: number | null;
  sources: Array<{ category: string; monthly_cents: number; rationale: string }>;
  tips: Array<{ title: string; detail: string }>;
  risks: string[];
}

/** Thrown when the model's answer does not match the contract. Maps to 502. */
export class InvalidReportError extends Error {
  constructor(message: string) {
    super(`Ungültige Antwort des Modells: ${message}`);
    this.name = "InvalidReportError";
  }
}

function asRecord(value: unknown, where: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new InvalidReportError(`${where} ist kein Objekt`);
  }
  return value as Record<string, unknown>;
}

function str(value: unknown, where: string): string {
  if (typeof value !== "string") throw new InvalidReportError(`${where} ist kein Text`);
  return value;
}

function nullableStr(value: unknown, where: string): string | null {
  if (value === null || value === undefined) return null;
  return str(value, where);
}

function bool(value: unknown, where: string): boolean {
  if (typeof value !== "boolean") throw new InvalidReportError(`${where} ist kein Boolean`);
  return value;
}

/**
 * Cents from the model. Safe-integer check rather than isInteger, for the same
 * reason as goals.ts: an out-of-range value would be bound as a double and
 * SQLite would store it as 'real', quietly turning later arithmetic into float
 * math. A model that answers 1e20 gets rejected, not persisted.
 */
function cents(value: unknown, where: string): number {
  if (!Number.isSafeInteger(value)) {
    throw new InvalidReportError(`${where} ist keine ganze Zahl in Cent`);
  }
  return value as number;
}

function nullableCents(value: unknown, where: string): number | null {
  if (value === null || value === undefined) return null;
  return cents(value, where);
}

function arr(value: unknown, where: string): unknown[] {
  if (!Array.isArray(value)) throw new InvalidReportError(`${where} ist keine Liste`);
  return value;
}

export function parseMonthReport(value: unknown): MonthReport {
  const root = asRecord(value, "Antwort");
  return {
    headline: str(root.headline, "headline"),
    findings: arr(root.findings, "findings").map((raw, i) => {
      const item = asRecord(raw, `findings[${i}]`);
      return {
        title: str(item.title, `findings[${i}].title`),
        detail: str(item.detail, `findings[${i}].detail`),
        amount_cents: nullableCents(item.amount_cents, `findings[${i}].amount_cents`),
        category: nullableStr(item.category, `findings[${i}].category`),
      };
    }),
    watch: arr(root.watch, "watch").map((raw, i) => {
      const item = asRecord(raw, `watch[${i}]`);
      return {
        title: str(item.title, `watch[${i}].title`),
        detail: str(item.detail, `watch[${i}].detail`),
      };
    }),
    suggestions: arr(root.suggestions, "suggestions").map((raw, i) => {
      const item = asRecord(raw, `suggestions[${i}]`);
      return {
        title: str(item.title, `suggestions[${i}].title`),
        detail: str(item.detail, `suggestions[${i}].detail`),
        monthly_cents: nullableCents(item.monthly_cents, `suggestions[${i}].monthly_cents`),
      };
    }),
  };
}

export function parseGoalPlan(value: unknown): GoalPlan {
  const root = asRecord(value, "Antwort");
  return {
    headline: str(root.headline, "headline"),
    assessment: str(root.assessment, "assessment"),
    feasible: bool(root.feasible, "feasible"),
    suggested_monthly_cents: nullableCents(
      root.suggested_monthly_cents,
      "suggested_monthly_cents"
    ),
    sources: arr(root.sources, "sources").map((raw, i) => {
      const item = asRecord(raw, `sources[${i}]`);
      return {
        category: str(item.category, `sources[${i}].category`),
        monthly_cents: cents(item.monthly_cents, `sources[${i}].monthly_cents`),
        rationale: str(item.rationale, `sources[${i}].rationale`),
      };
    }),
    tips: arr(root.tips, "tips").map((raw, i) => {
      const item = asRecord(raw, `tips[${i}]`);
      return {
        title: str(item.title, `tips[${i}].title`),
        detail: str(item.detail, `tips[${i}].detail`),
      };
    }),
    risks: arr(root.risks, "risks").map((raw, i) => str(raw, `risks[${i}]`)),
  };
}
