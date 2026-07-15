import type { Database } from "better-sqlite3";

/**
 * Rule-based auto-categorization. Deterministic, offline, explainable.
 *
 * - Rules are applied ordered by priority DESC (ties: lower id first, stable).
 * - field: 'counterparty' | 'purpose' | 'both' ('both' matches either).
 * - pattern is a case-insensitive substring by default; if the pattern is
 *   wrapped in slashes (/…/) it is treated as a case-insensitive regex.
 * - An invalid regex never crashes categorization — the rule is skipped.
 * - First match wins.
 */
export interface Rule {
  id: number;
  priority: number;
  field: "counterparty" | "purpose" | "both";
  pattern: string;
  category_id: number;
  active: number;
}

export interface CategorizableTx {
  counterparty: string | null;
  purpose: string | null;
}

/**
 * "/…/" marks a regex pattern. Exported so the API can validate regex syntax
 * at rule creation (400 on invalid); the engine still skips invalid regexes
 * at match time as defense in depth.
 */
export function isRegexPattern(pattern: string): boolean {
  return pattern.length > 2 && pattern.startsWith("/") && pattern.endsWith("/");
}

export function ruleMatches(rule: Rule, tx: CategorizableTx): boolean {
  const haystacks: string[] =
    rule.field === "both"
      ? [tx.counterparty ?? "", tx.purpose ?? ""]
      : [(rule.field === "counterparty" ? tx.counterparty : tx.purpose) ?? ""];

  if (isRegexPattern(rule.pattern)) {
    let re: RegExp;
    try {
      re = new RegExp(rule.pattern.slice(1, -1), "i");
    } catch {
      return false; // invalid regex -> skip rule, never crash
    }
    return haystacks.some((h) => re.test(h));
  }
  const needle = rule.pattern.toLowerCase();
  if (needle === "") return false;
  return haystacks.some((h) => h.toLowerCase().includes(needle));
}

/** Returns the category_id of the first matching active rule, or null. */
export function categorize(tx: CategorizableTx, rules: Rule[]): number | null {
  const ordered = [...rules]
    .filter((r) => r.active !== 0)
    .sort((a, b) => b.priority - a.priority || a.id - b.id);
  for (const rule of ordered) {
    if (ruleMatches(rule, tx)) return rule.category_id;
  }
  return null;
}

export function loadActiveRules(db: Database): Rule[] {
  return db
    .prepare("SELECT id, priority, field, pattern, category_id, active FROM rules WHERE active = 1")
    .all() as Rule[];
}

/**
 * Re-run all active rules against transactions that have no category yet
 * (used right after a rule is created). Returns the number of transactions
 * that received a category.
 */
export function applyRulesToUncategorized(db: Database): number {
  const rules = loadActiveRules(db);
  if (rules.length === 0) return 0;
  const candidates = db
    .prepare("SELECT id, counterparty, purpose FROM transactions WHERE category_id IS NULL")
    .all() as Array<{ id: number; counterparty: string | null; purpose: string | null }>;
  const update = db.prepare("UPDATE transactions SET category_id = ? WHERE id = ?");
  let applied = 0;
  const run = db.transaction(() => {
    for (const tx of candidates) {
      const categoryId = categorize(tx, rules);
      if (categoryId !== null) {
        update.run(categoryId, tx.id);
        applied++;
      }
    }
  });
  run();
  return applied;
}
