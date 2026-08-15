import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Hono } from "hono";
import type { Database } from "better-sqlite3";
import { createApp } from "../src/app";
import { createTestDb } from "./helpers";

/**
 * GET /api/config — the UI's language bootstrap (phase 7).
 *
 * The endpoint exists so the public demo can open in English via an env var
 * while Noah's Mac, which never sets it, keeps opening in German. That fallback
 * is the behaviour worth pinning down: a missing or nonsensical value must
 * produce German, never an error and never an undefined language the UI would
 * have to guess about.
 */

let db: Database;
let app: Hono;
const ORIGINAL = process.env.KASSENSTURZ_DEFAULT_LANG;

beforeEach(() => {
  db = createTestDb();
  app = createApp(db);
  delete process.env.KASSENSTURZ_DEFAULT_LANG;
});

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.KASSENSTURZ_DEFAULT_LANG;
  else process.env.KASSENSTURZ_DEFAULT_LANG = ORIGINAL;
});

async function config(): Promise<{ defaultLang: string }> {
  const res = await app.request("/api/config");
  expect(res.status).toBe(200);
  return (await res.json()) as { defaultLang: string };
}

describe("GET /api/config", () => {
  it("defaults to German when the env var is unset (Noah's Mac)", async () => {
    expect(await config()).toEqual({ defaultLang: "de" });
  });

  it("serves English when the deploy asks for it", async () => {
    process.env.KASSENSTURZ_DEFAULT_LANG = "en";
    expect(await config()).toEqual({ defaultLang: "en" });
  });

  it("accepts surrounding whitespace and any casing", async () => {
    process.env.KASSENSTURZ_DEFAULT_LANG = "  EN ";
    expect(await config()).toEqual({ defaultLang: "en" });
  });

  it("falls back to German for an unsupported or empty value", async () => {
    for (const value of ["fr", "", "   ", "english", "de-DE"]) {
      process.env.KASSENSTURZ_DEFAULT_LANG = value;
      expect(await config(), value).toEqual({ defaultLang: "de" });
    }
  });

  it("reads the variable per request, so no restart is needed to change it", async () => {
    expect(await config()).toEqual({ defaultLang: "de" });
    process.env.KASSENSTURZ_DEFAULT_LANG = "en";
    expect(await config()).toEqual({ defaultLang: "en" });
  });

  it("touches no data — it is reachable on an empty database", async () => {
    const empty = createApp(createTestDb());
    const res = await empty.request("/api/config");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ defaultLang: "de" });
  });
});
