-- 004_goals: savings goals for phase 3 (spec in docs/schema.md).
-- Purely additive: two new tables, no rebuild of an existing one, so this
-- migration deliberately carries NO `-- runner:foreign_keys=off` marker.

CREATE TABLE goals (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  -- a goal of 0 (or a negative one) is not a goal; also guarantees that
  -- progress = saved/target never divides by zero
  target_cents INTEGER NOT NULL CHECK (target_cents > 0),
  -- ISO 'YYYY-MM-DD'; NULL = no deadline -> no monthly rate computable
  target_date TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE goal_allocations (
  id INTEGER PRIMARY KEY,
  -- allocations without their goal are meaningless -> CASCADE
  goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  -- format check only: GLOB cannot rule out '2026-13'. The API additionally
  -- validates the month with MONTH_RE (month 01-12).
  month TEXT NOT NULL CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'),
  -- 0 is not an allocation but its absence (the API deletes the row instead);
  -- negatives are rejected with 400. See docs/decisions.md 2026-07-16.
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0)
);

-- One allocation per goal and month: a correction is an UPDATE, not a second
-- row. Carries the upsert (ON CONFLICT(goal_id, month)) and covers lookups by
-- goal_id as its prefix.
CREATE UNIQUE INDEX idx_goal_allocations_goal_month ON goal_allocations(goal_id, month);
