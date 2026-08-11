import { existsSync } from "node:fs";
import path from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createApp } from "./app";
import { migrate, openDb, resolveDbPath, ROOT_DIR } from "./db";
import { seedDemoData } from "./demoSeed";

// @hono/node-server's serveStatic resolves paths relative to process.cwd(),
// not to this file — and cwd depends on how the process was launched (e.g.
// `npm run start -w server` sets cwd to server/, not the repo root). Pin cwd
// to ROOT_DIR (itself computed from this file's location, not cwd) so every
// relative path below means the same thing regardless of invocation.
process.chdir(ROOT_DIR);

// PORT lets a second, isolated instance run next to the normal one (QA and
// browser verification against a throwaway DB via KASSENSTURZ_DB).
const PORT = Number(process.env.PORT ?? 3178);

// Binds localhost-only by default — a financial app has no reason to be
// reachable on the network (decisions.md 2026-07-15). The public portfolio
// deploy (phase 6) sets HOST=0.0.0.0 explicitly in its own environment; Noah's
// Mac never does, so his local server's exposure is unchanged.
const HOST = process.env.HOST ?? "127.0.0.1";

// KASSENSTURZ_DB env var overrides data/kassensturz.db (throwaway DB for QA)
const db = openDb(resolveDbPath());
const applied = migrate(db);
if (applied.length > 0) {
  console.log(`Migrations applied: ${applied.join(", ")}`);
}

// DEMO_SEED is set only in the public deploy's own environment — Noah's Mac
// never sets it, so this can never run against his real data even if the
// guard inside seedDemoData() (skips a non-empty database) were ever removed.
if (process.env.DEMO_SEED === "true") {
  seedDemoData(db);
}

const app = createApp(db);

// The built frontend is served from the SAME process/origin as the API when
// present (phase 6 deploy) — auto-detected by the built file existing, not a
// flag, so dev never accidentally serves a stale build and the deploy never
// has to remember to set one. Registered after createApp()'s /api/* routes,
// so a matched API request never reaches this.
//
// ONE middleware, not a wildcard + separate SPA-fallback: this app has no
// client-side router (App.tsx is a single page switching views via
// useState), so there is nothing to fall back FOR. A second `app.get("*", …)`
// serving index.html for literally any unmatched path is exactly what broke
// `/api/<typo>` — it intercepted the request before Hono's own
// `app.notFound()` ever got a chance to answer with the honest JSON 404
// docs/api.md promises. `index: "index.html"` on the single middleware below
// serves the app for "/" and passes anything genuinely unmatched (including a
// mistyped /api/* path) through to notFound(), which is what we want.
const distIndex = path.join(ROOT_DIR, "web", "dist", "index.html");
if (existsSync(distIndex)) {
  app.use("/*", serveStatic({ root: "web/dist", index: "index.html" }));
  console.log("Serving built frontend from web/dist");
}

serve({ fetch: app.fetch, port: PORT, hostname: HOST }, (info) => {
  console.log(`Kassensturz server: http://localhost:${info.port}/api/health`);
});
