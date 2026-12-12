-- What a player guessed on the way to a result: one entry per question (its
-- key, each wrong guess as entered, null for a hint taken), as compact JSON
-- checked by validateGuesses (worker/api-lib.mjs). NULL for a result from
-- before this existed, or one finished on a device that does not know its
-- guesses. A leaderboard row opens to show it to the others who finished
-- that daily (docs/PLAN.md §API, "Guesses").
ALTER TABLE scores ADD COLUMN guesses TEXT;
