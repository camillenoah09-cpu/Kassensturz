import type { Category, CategoryKind } from "../lib/api";

/** German labels for category kinds — used in option lists and forms. */
export const KIND_LABEL: Record<CategoryKind, string> = {
  income: "Einnahme",
  expense: "Ausgabe",
  transfer: "Umbuchung",
};

/**
 * Shared option list for every category <select> (assign, rule form,
 * inline re-categorize). The empty option maps to categoryId null; its label
 * is configurable ("Wählen …" as placeholder vs. "— keine —" as explicit
 * "no category" choice).
 */
export function CategoryOptions({
  categories,
  emptyLabel = "Wählen …",
}: {
  categories: Category[];
  emptyLabel?: string;
}) {
  return (
    <>
      <option value="">{emptyLabel}</option>
      {categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name} ({KIND_LABEL[c.kind]})
        </option>
      ))}
    </>
  );
}
