import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { accountLabel } from "./accounts";
import { categoryLabel } from "./categories";
import { LANGS, MESSAGES, isLang } from "./messages";
import { presetLabel } from "./presets";

// TypeScript already guarantees that `en` has the same keys as `de` (Messages
// is inferred from the German catalog). These tests cover what the compiler
// cannot see: empty strings, forgotten translations left verbatim in German,
// and seed categories added later without an English label.

const de = MESSAGES.de;
const en = MESSAGES.en;

type Entry = [string, string | ((...args: never[]) => string)];

/** Every leaf of a catalog as "section.key" -> value. */
function entries(catalog: typeof de): Entry[] {
  return Object.entries(catalog).flatMap(([section, group]) =>
    Object.entries(group).map(
      ([key, value]) => [`${section}.${key}`, value] as Entry,
    ),
  );
}

/**
 * Calls a message function with placeholder arguments so its output can be
 * inspected. The catalog only ever takes numbers, strings, a nullable string
 * and one options object, so a fixed set of stand-ins covers every entry.
 */
function render(value: Entry[1]): string {
  if (typeof value === "string") return value;
  const fn = value as (...args: unknown[]) => string;
  const candidates: unknown[][] = [
    [],
    [1],
    ["X"],
    [1, "X"],
    ["X", "Y"],
    ["X", "Y", 1],
    [1, null],
    [{ months: 1, categories: 1, counterparties: 1, recurring: 1, goals: 1 }],
  ];
  for (const args of candidates) {
    try {
      const out = fn(...args);
      if (typeof out === "string") return out;
    } catch {
      // wrong arity/shape for this entry — try the next stand-in
    }
  }
  throw new Error("Nachricht konnte nicht gerendert werden");
}

describe("Nachrichtenkatalog", () => {
  it("kennt genau die zwei unterstützten Sprachen", () => {
    expect([...LANGS]).toEqual(["de", "en"]);
    expect(isLang("de")).toBe(true);
    expect(isLang("en")).toBe(true);
    expect(isLang("fr")).toBe(false);
    expect(isLang(undefined)).toBe(false);
  });

  it("hat im Englischen exakt dieselben Schlüssel wie im Deutschen", () => {
    const deKeys = entries(de).map(([k]) => k).sort();
    const enKeys = entries(en).map(([k]) => k).sort();
    expect(enKeys).toEqual(deKeys);
  });

  it("hat nirgends einen leeren Text", () => {
    for (const [key, value] of [...entries(de), ...entries(en)]) {
      expect(render(value).trim(), key).not.toBe("");
    }
  });

  it("enthält im englischen Katalog keine deutschen Umlaute oder ß", () => {
    // Cheap but effective smoke test for a German string left behind: every
    // long German UI text in this app carries an umlaut somewhere.
    for (const [key, value] of entries(en)) {
      expect(render(value), key).not.toMatch(/[äöüÄÖÜß]/);
    }
  });

  it("übersetzt Texte tatsächlich, statt das Deutsche zu spiegeln", () => {
    const deRendered = new Map(entries(de).map(([k, v]) => [k, render(v)]));
    const identical = entries(en)
      .filter(([key, value]) => render(value) === deRendered.get(key))
      .map(([key]) => key);
    // A handful of words are genuinely identical in both languages — they are
    // listed explicitly, so a NEW accidental copy fails this test instead of
    // hiding among them.
    expect(identical.sort()).toEqual(
      [
        "common.name", // Name
        "common.optional", // (optional)
        "import.iban", // IBAN (optional)
        "import.preset", // Preset
        "import.title", // Import
        "nav.dashboard", // Dashboard
        "nav.import", // Import
      ].sort(),
    );
  });
});

describe("Ein- und Mehrzahl", () => {
  // "1 Sparziele" / "1 savings goals" is the kind of detail that costs trust in
  // a portfolio demo, so every counted message is checked at 1 and at 2.
  it("beugt jede gezählte Zahl in beiden Sprachen", () => {
    for (const [lang, cat] of [["de", de], ["en", en]] as const) {
      const one = cat.agent.payloadCounts({
        months: 1, categories: 1, counterparties: 1, recurring: 1, goals: 1,
      });
      const many = cat.agent.payloadCounts({
        months: 2, categories: 2, counterparties: 2, recurring: 2, goals: 2,
      });
      // "Empfänger" is identical in both numbers, so 4 of the 5 must differ.
      const changed = one
        .split(" · ")
        .filter((part, i) => part.slice(1) !== many.split(" · ")[i]!.slice(1));
      expect(changed.length, `${lang}: ${one} / ${many}`).toBeGreaterThanOrEqual(4);

      expect(cat.dashboard.bookingCount(1), lang).not.toBe(
        cat.dashboard.bookingCount(2).replace("2", "1"),
      );
      expect(cat.uncategorized.ruleApplied(1), lang).not.toBe(
        cat.uncategorized.ruleApplied(2).replace("2", "1"),
      );
      expect(cat.dashboard.uncategorizedWarning(1, "X"), lang).not.toBe(
        cat.dashboard.uncategorizedWarning(2, "X").replace("2", "1"),
      );
      expect(cat.goals.openMonths(1, null), lang).not.toBe(
        cat.goals.openMonths(2, null).replace("2", "1"),
      );
      expect(cat.goals.whatIfResult("R", "M", 1), lang).not.toBe(
        cat.goals.whatIfResult("R", "M", 2).replace("2", "1"),
      );
      expect(cat.agent.goalMonthsLeft(1), lang).not.toBe(
        cat.agent.goalMonthsLeft(2).replace("2", "1"),
      );
    }
  });

  it("hängt das Zieldatum nur an, wenn es eines gibt", () => {
    for (const cat of [de, en]) {
      expect(cat.goals.openMonths(3, null)).not.toContain("2027");
      expect(cat.goals.openMonths(3, "Juni 2027")).toContain("Juni 2027");
    }
  });
});

describe("categoryLabel", () => {
  it("lässt Namen im Deutschen unangetastet", () => {
    expect(categoryLabel("Miete/Wohnen", "de")).toBe("Miete/Wohnen");
    expect(categoryLabel("Unkategorisiert", "de")).toBe("Unkategorisiert");
  });

  it("übersetzt die Standardkategorien ins Englische", () => {
    expect(categoryLabel("Lebensmittel", "en")).toBe("Groceries");
    expect(categoryLabel("Sparen/Depot", "en")).toBe("Savings & investments");
    expect(categoryLabel("Unkategorisiert", "en")).toBe("Uncategorized");
  });

  it("reicht eigene Kategorien unverändert durch, statt zu raten", () => {
    // Noah's own categories have no English name — inventing one would make
    // the UI disagree with the database.
    expect(categoryLabel("Kreditkarte (Aufladung)", "en")).toBe(
      "Kreditkarte (Aufladung)",
    );
    expect(categoryLabel("", "en")).toBe("");
  });

  it("übersetzt nicht in die Datenbank hinein", () => {
    // Guard for the whole approach: translation is a render-time lookup, so the
    // stored name must be recoverable — categoryLabel never mutates its input.
    const stored = "Miete/Wohnen";
    categoryLabel(stored, "en");
    expect(stored).toBe("Miete/Wohnen");
  });

  it("übersetzt jede Kategorie aus dem Seed (002_seed.sql)", () => {
    // Reads the migration rather than a hand-copied list: a category added to
    // the seed without an English label fails here instead of showing up as a
    // lone German word in the English demo.
    const here = path.dirname(fileURLToPath(import.meta.url));
    const sql = readFileSync(
      path.join(here, "..", "..", "..", "db", "migrations", "002_seed.sql"),
      "utf8",
    );
    const insert = sql.slice(sql.indexOf("INSERT OR IGNORE INTO categories"));
    const seeded = [...insert.matchAll(/\('([^']+)',\s*'(?:income|expense|transfer)'\)/g)].map(
      (match) => match[1]!,
    );

    expect(seeded.length).toBeGreaterThanOrEqual(9);
    for (const name of seeded) {
      expect(categoryLabel(name, "en"), name).not.toBe(name);
    }
  });
});

describe("accountLabel", () => {
  it("übersetzt das Standardkonto aus dem Seed, aber nichts erfundenes", () => {
    expect(accountLabel("Girokonto", "de")).toBe("Girokonto");
    expect(accountLabel("Girokonto", "en")).toBe("Current account");
    // Noah's own accounts have no English name — passing them through is the
    // honest outcome, same rule as categories.
    expect(accountLabel("Kreditkarte VR-Bank", "en")).toBe("Kreditkarte VR-Bank");
  });

  it("übersetzt das Konto, das Migration 002 tatsächlich anlegt", () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const sql = readFileSync(
      path.join(here, "..", "..", "..", "db", "migrations", "002_seed.sql"),
      "utf8",
    );
    const match = /SELECT '([^']+)',\s*'giro'/.exec(sql);
    expect(match, "Standardkonto in 002_seed.sql nicht gefunden").not.toBeNull();
    const seededAccount = match![1]!;
    expect(accountLabel(seededAccount, "en")).not.toBe(seededAccount);
  });
});

describe("presetLabel", () => {
  const GENERIC = "Generisch (Buchungstag;Wertstellung;Betrag;Empfänger;Verwendungszweck)";

  it("lässt die Server-Beschriftung im Deutschen unangetastet", () => {
    expect(presetLabel("generic", GENERIC, "de")).toBe(GENERIC);
    expect(presetLabel("ing", "ING", "de")).toBe("ING");
  });

  it("übersetzt beim generischen Preset nur das Wort, nicht die Spaltennamen", () => {
    const label = presetLabel("generic", GENERIC, "en");
    expect(label.startsWith("Generic")).toBe(true);
    // The column list is the literal CSV header the parser matches — it has to
    // stay German, or it would describe a file no German bank exports.
    expect(label).toContain("Buchungstag;Wertstellung;Betrag;Empfänger;Verwendungszweck");
  });

  it("reicht Bank-Eigennamen unverändert durch", () => {
    for (const [id, label] of [
      ["sparkasse-camt", "Sparkasse (CAMT-Format)"],
      ["ing", "ING"],
      ["vr-bank", "VR-Bank / Volksbank (Umsatz-Export)"],
      ["kuenftiges-preset", "Irgendeine Bank"],
    ] as const) {
      expect(presetLabel(id, label, "en"), id).toBe(label);
    }
  });
});
