/**
 * Decode a bank CSV byte buffer to a string.
 *
 * Strategy (German bank exports are hostile territory):
 * 1. UTF-8 BOM present -> strip it, decode as UTF-8.
 * 2. UTF-16 BOM present (FF FE little-endian / FE FF big-endian) -> strip it,
 *    decode as UTF-16. Excel's "Unicode Text" copies are UTF-16LE with BOM;
 *    without this they'd fall through to Latin-1 as NUL-riddled garbage and
 *    produce a misleading "Kopfzeile nicht gefunden".
 * 3. Try strict UTF-8 (TextDecoder with fatal: true) — no silent mojibake.
 * 4. Fallback to ISO-8859-1 (Latin-1), the classic encoding of German bank exports.
 */
export function decodeCsvBuffer(input: Uint8Array): string {
  let bytes = input;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("iso-8859-1").decode(bytes);
  }
}
