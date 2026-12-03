-- Music preferences saved on the account (the "Your music" filter: decades
-- and genres), so they follow a player from one device to the next.
-- Canonical compact JSON, e.g. {"decades":[1980,1990],"genres":["Pop","Rock"]}
-- (validatePrefs in api-lib.mjs). NULL = never saved; accounts only.
ALTER TABLE players ADD COLUMN prefs TEXT;
