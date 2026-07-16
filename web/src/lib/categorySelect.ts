// Mapping between category <select> values (strings) and the API's
// categoryId (number | null). The empty option "" means "no category".

export function categoryIdFromSelectValue(value: string): number | null {
  return value === "" ? null : Number(value);
}

export function selectValueFromCategoryId(id: number | null): string {
  return id === null ? "" : String(id);
}
