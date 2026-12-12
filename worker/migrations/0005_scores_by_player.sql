-- A player's stats (/player) ask for "every result of this player". Both
-- other indexes lead with the board or the day, so that question walked the
-- whole table. This one answers it from that player's rows alone (and so
-- does /me, which asks for a player's recent days).
CREATE INDEX IF NOT EXISTS scores_player ON scores (player_id, date);
