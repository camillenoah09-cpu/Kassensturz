-- 006_agent_call_log: insert-only audit log of every successful agent call
-- (spec in docs/schema.md). Purely additive, no `-- runner:foreign_keys=off`
-- marker needed.
--
-- Separate from agent_reports on purpose: reports are upserted (regenerating
-- overwrites the same row, per decisions.md 2026-08-10), so counting rows in
-- agent_reports would undercount real calls — a second "Neu erzeugen" click
-- on the same month still spends a real call but never adds a row. This
-- table exists to answer "how many calls actually happened today", which
-- only matters once a call can cost real money (decisions.md 2026-08-11:
-- the public demo pays per token via an API key, not a subscription).

CREATE TABLE agent_call_log (
  id INTEGER PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- The only query this table serves is "how many rows today" — an index on
-- created_at makes that a range scan instead of a full table scan once the
-- log has run for a while.
CREATE INDEX idx_agent_call_log_created_at ON agent_call_log(created_at);
