import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { migrate, openDb, resolveDbPath } from "./db";

const PORT = 3178;

// KASSENSTURZ_DB env var overrides data/kassensturz.db (throwaway DB for QA)
const db = openDb(resolveDbPath());
const applied = migrate(db);
if (applied.length > 0) {
  console.log(`Migrations applied: ${applied.join(", ")}`);
}

const app = createApp(db);

serve({ fetch: app.fetch, port: PORT, hostname: "127.0.0.1" }, (info) => {
  console.log(`Kassensturz server: http://localhost:${info.port}/api/health`);
});
