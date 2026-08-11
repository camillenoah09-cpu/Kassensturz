import { describe, expect, it } from "vitest";
import { redactCounterparty } from "../src/agent/redact";

/**
 * Every expectation is hand-written from the rule, not from the output:
 * "which identifiers must not survive, and which real merchant names must?"
 * A test that only records what the regex currently does would pass just as
 * happily with the regex deleted.
 */

describe("redactCounterparty", () => {
  it("keeps a plain merchant name untouched", () => {
    expect(redactCounterparty("REWE Markt GmbH")).toBe("REWE Markt GmbH");
  });

  it("keeps short numbers — they are part of real names, not identifiers", () => {
    // The whole reason the digit threshold is 6 and not 2: these are names.
    expect(redactCounterparty("Tankstelle 24")).toBe("Tankstelle 24");
    expect(redactCounterparty("Bäckerei 1893")).toBe("Bäckerei 1893");
    // 5 digits is still under the threshold (postcodes, small store numbers)
    expect(redactCounterparty("Filiale 12345")).toBe("Filiale 12345");
  });

  it("strips a 6-digit run — the first length that reads as a customer number", () => {
    expect(redactCounterparty("SPOTIFY 123456")).toBe("SPOTIFY [Nr]");
  });

  it("strips an IBAN as one token, not as a stranded country prefix", () => {
    // The ordering guard: if the digit rule ran first, "DE89370400440532013000"
    // would become "DE89[Nr]" — country and check digits left behind.
    expect(redactCounterparty("Miete DE89370400440532013000")).toBe("Miete [IBAN]");
  });

  it("strips a spaced card number as one token", () => {
    // Same ordering guard on the other side: the plain digit rule would leave
    // "[Nr] [Nr] [Nr] [Nr]" and pretend four identifiers were found.
    expect(redactCounterparty("Kartenzahlung 4111 1111 1111 1111")).toBe(
      "Kartenzahlung [Nr]"
    );
  });

  it("collapses the whitespace that fixed-width bank exports leave behind", () => {
    expect(redactCounterparty("  REWE\tMarkt\n GmbH  ")).toBe("REWE Markt GmbH");
  });

  it("returns null for nothing worth sending", () => {
    expect(redactCounterparty(null)).toBeNull();
    expect(redactCounterparty(undefined)).toBeNull();
    expect(redactCounterparty("")).toBeNull();
    expect(redactCounterparty("   ")).toBeNull();
    // a field that was ONLY an identifier carries no information once redacted
    expect(redactCounterparty("DE89370400440532013000")).toBeNull();
    expect(redactCounterparty("123456789")).toBeNull();
    expect(redactCounterparty("123456 / 987654")).toBeNull();
  });

  it("truncates past 80 characters", () => {
    const long = `${"A".repeat(90)} GmbH`;
    const out = redactCounterparty(long);
    // 80 kept + the ellipsis character
    expect(out).toBe(`${"A".repeat(80)}…`);
    expect(out).toHaveLength(81);
  });

  it("is not fooled by lowercase IBANs", () => {
    expect(redactCounterparty("miete de89370400440532013000")).toBe("miete [IBAN]");
  });
});
