import { useI18n } from "../i18n/context";
import type { Category } from "../lib/api";

/**
 * Shared option list for every category <select> (assign, rule form,
 * inline re-categorize). The empty option maps to categoryId null; its label
 * is configurable (placeholder "Wählen …" vs. explicit "— keine —"), and
 * defaults to the placeholder when the caller says nothing.
 *
 * Category names are translated for display only (i18n/categories.ts) — the
 * option VALUE stays the numeric id, so what gets submitted is unaffected by
 * the display language.
 */
export function CategoryOptions({
  categories,
  emptyLabel,
}: {
  categories: Category[];
  emptyLabel?: string;
}) {
  const { m, fmt } = useI18n();
  return (
    <>
      <option value="">{emptyLabel ?? m.transactions.choose}</option>
      {categories.map((c) => (
        <option key={c.id} value={c.id}>
          {fmt.category(c.name)} ({m.categoryKind[c.kind]})
        </option>
      ))}
    </>
  );
}
