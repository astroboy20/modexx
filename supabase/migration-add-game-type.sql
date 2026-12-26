-- ============================================================
-- Modexx — Record which game each attempt was played on
-- Run in Supabase SQL Editor (idempotent, safe to re-run).
--
-- Until now every leaderboard entry was an Option Quiz attempt, so
-- existing rows are backfilled to 'quiz' by the column default.
-- New jigsaw attempts insert game_type = 'jigsaw', therefore a player
-- who first plays the quiz and then the jigsaw has a mixed history:
--   attempt_number 1 -> 'quiz', attempt_number 2 -> 'jigsaw'
-- and "last game played" is the game_type of the highest attempt_number.
-- ============================================================

alter table public.leaderboard_entries
  add column if not exists game_type varchar(20) not null default 'quiz'
    check (game_type in ('quiz', 'jigsaw'));

-- Recreate the best-score view including game_type of the best entry.
-- DROP first: CREATE OR REPLACE VIEW cannot insert a column mid-view
-- (Postgres error 42P16), it can only append columns at the end.
drop view if exists public.leaderboard_best;
create view public.leaderboard_best as
  select distinct on (player_id, monument_slug)
    id,
    player_id,
    monument_slug,
    display_name,
    voters_card_number,
    game_type,
    score,
    correct_count,
    completion_seconds,
    attempt_number,
    completed_at
  from public.leaderboard_entries
  order by player_id, monument_slug, score desc, correct_count desc, completion_seconds asc;
