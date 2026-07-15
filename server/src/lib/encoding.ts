/**
 * Decode a bank CSV byte buffer to a string.
 *
 * Strategy (German bank exports are hostile territory):
 * 1. UTF-8 BOM present -> strip it, decode as UTF-8.
 * 2. Try strict UTF-8 (TextDecoder with fatal: true) — no silent mojibake.
 * 3. Fallback to ISO-8859-1 (Latin-1), the classic encoding of German bank exports.
 */
export function decodeCsvBuffer(input: Uint8Array): string {
  let bytes = input;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("iso-8859-1").decode(bytes);
  }
}
