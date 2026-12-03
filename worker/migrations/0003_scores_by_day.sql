-- Listing a game's boards for a day (/boards) asks for "every board on this
-- date". The first index leads with `board`, so that question walked a game's
-- filtered-board rows across every retained day. This one answers it from
-- that day's rows alone.
CREATE INDEX IF NOT EXISTS scores_day ON scores (date, board);
