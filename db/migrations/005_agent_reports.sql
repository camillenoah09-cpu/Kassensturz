-- 005_agent_reports: cached reports from the AI agent (spec in docs/schema.md).
-- Purely additive: one new table plus its index, no rebuild of an existing one,
-- so this migration deliberately carries NO `-- runner:foreign_keys=off` marker.

CREATE TABLE agent_reports (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('month', 'goal')),
  -- kind='month' -> the month 'YYYY-MM'; kind='goal' -> the goals.id as text.
  -- Deliberately no FK: it would need one nullable column per kind. A deleted
  -- goal leaves its report orphaned; the API filters those out on read.
  subject TEXT NOT NULL,
  -- format check only, same limitation as goal_allocations.month: GLOB cannot
  -- rule out '2026-13'. The API additionally validates with MONTH_RE.
  context_month TEXT NOT NULL CHECK (context_month GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'),
  -- the model's answer, validated against the JSON schema before it lands here
  body_json TEXT NOT NULL,
  -- exactly the payload that left the machine — this is the auditable half of
  -- the privacy promise, not a debug field
  context_json TEXT NOT NULL,
  model TEXT NOT NULL,
  -- estimated equivalent cost in millionths of a USD. NOT money under iron
  -- rule 1 (not EUR, never booked, never summed into a balance) — integer
  -- anyway, because float drift has no place even in an estimate.
  cost_usd_micros INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- One report per (kind, subject, context_month): regenerating overwrites via
-- upsert. context_month belongs in the key because the same savings plan
-- computed in August is a different report than in July (different remaining
-- months, different rate) — without it, an August click would silently
-- overwrite the July analysis.
CREATE UNIQUE INDEX idx_agent_reports_kind_subject_month
  ON agent_reports(kind, subject, context_month);
