-- D1 bills rows READ, and the Workers Free plan allows 5,000,000 a day across
-- the whole Cloudflare account (docs/OPERATIONS.md §D1 read budget). Two
-- things here read more the busier a day got. This migration makes both a
-- handful of rows however many play.

-- 1. "Every streak of this player" (/me on each visit, /player, signing in).
-- The primary key leads with `board`, so that question read EVERY streak in
-- the table. This answers it from the player's own rows, already in board
-- order.
CREATE INDEX IF NOT EXISTS streaks_player ON streaks (player_id, board);

-- 2. A board's size and a result's rank. Both were counted from the day's
-- scores — one row read per player, on every /score, /board and /boards, so
-- a day's cost grew with the SQUARE of its players. A score is one of 21
-- values (0..500 in 25s), so a day's board is kept as at most 21 rows here:
-- how many results have each score. The size is their sum, and the rank of a
-- score is one more than the sum of those above it.
--
-- The three triggers keep it exact, in the same transaction as the change to
-- `scores`: a new result, a deleted one (the retention prune, an anonymous
-- device folded into an account), and a fix made by hand. An INSERT OR
-- IGNORE that is ignored fires nothing. (Never INSERT OR REPLACE into
-- `scores`: a row replaced that way is not seen by the DELETE trigger.) A
-- count that reaches zero is removed, so this table is always exactly
-- `SELECT date, board, score, COUNT(*) FROM scores GROUP BY 1, 2, 3`.
CREATE TABLE IF NOT EXISTS score_tally (
  date  TEXT    NOT NULL,             -- YYYY-MM-DD
  board TEXT    NOT NULL,
  score INTEGER NOT NULL,
  n     INTEGER NOT NULL,             -- results with this score
  PRIMARY KEY (date, board, score)
) WITHOUT ROWID;

CREATE TRIGGER IF NOT EXISTS scores_tally_insert AFTER INSERT ON scores
BEGIN
  INSERT INTO score_tally (date, board, score, n)
  VALUES (NEW.date, NEW.board, NEW.score, 1)
  ON CONFLICT (date, board, score) DO UPDATE SET n = n + 1;
END;

CREATE TRIGGER IF NOT EXISTS scores_tally_delete AFTER DELETE ON scores
BEGIN
  UPDATE score_tally SET n = n - 1
  WHERE date = OLD.date AND board = OLD.board AND score = OLD.score;
  DELETE FROM score_tally
  WHERE date = OLD.date AND board = OLD.board AND score = OLD.score AND n <= 0;
END;

CREATE TRIGGER IF NOT EXISTS scores_tally_update
AFTER UPDATE OF date, board, score ON scores
BEGIN
  UPDATE score_tally SET n = n - 1
  WHERE date = OLD.date AND board = OLD.board AND score = OLD.score;
  DELETE FROM score_tally
  WHERE date = OLD.date AND board = OLD.board AND score = OLD.score AND n <= 0;
  INSERT INTO score_tally (date, board, score, n)
  VALUES (NEW.date, NEW.board, NEW.score, 1)
  ON CONFLICT (date, board, score) DO UPDATE SET n = n + 1;
END;

-- The results already there. After the triggers, and OR REPLACE with a fresh
-- count: a result that arrives while this runs is counted once either way.
INSERT OR REPLACE INTO score_tally (date, board, score, n)
SELECT date, board, score, COUNT(*) FROM scores GROUP BY date, board, score;
