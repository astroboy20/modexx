-- ============================================================
-- Modexx — Supabase Schema
-- Run this in your Supabase project: SQL Editor → New Query
-- ============================================================

-- Players table
create table if not exists public.players (
  id           uuid primary key default gen_random_uuid(),
  display_name varchar(20) not null,
  display_name_key varchar(20) not null unique,  -- lowercase for uniqueness check
  -- 'admin' is the platform overseer role; it is provisioned via SQL only,
  -- never selectable at signup (see migration-add-admin-role.sql).
  user_role    varchar(20) not null default 'participant' check (user_role in ('participant', 'organizer', 'admin')),
  created_at   timestamptz not null default now()
);

-- Leaderboard entries table
create table if not exists public.leaderboard_entries (
  id                  uuid primary key default gen_random_uuid(),
  player_id           uuid not null references public.players(id) on delete cascade,
  monument_slug       varchar(50) not null,
  display_name        varchar(20) not null,
  voters_card_number  varchar(50),
  game_type           varchar(20) not null default 'quiz' check (game_type in ('quiz', 'jigsaw')),
  score               int not null check (score >= 0 and score <= 1000),  -- cumulative score
  correct_count       int not null check (correct_count >= 0 and correct_count <= 10),
  completion_seconds  int not null check (completion_seconds >= 0),
  attempt_number      int not null default 1 check (attempt_number >= 1 and attempt_number <= 10),
  completed_at        timestamptz not null default now()
);

-- Exploration progress tracking table (for two-device sync)
create table if not exists public.exploration_progress (
  id                uuid primary key default gen_random_uuid(),
  player_id         uuid not null references public.players(id) on delete cascade,
  monument_slug     varchar(50) not null,
  hotspot_id        varchar(50) not null,
  scanned_at        timestamptz not null default now(),
  unique(player_id, monument_slug, hotspot_id)
);

-- Index for fast leaderboard queries per monument
create index if not exists leaderboard_entries_monument_idx
  on public.leaderboard_entries (monument_slug, score desc, correct_count desc, completion_seconds asc);

-- Index for finding a player's best score
create index if not exists leaderboard_entries_player_idx
  on public.leaderboard_entries (player_id, monument_slug);

-- Index for fast progress queries
create index if not exists exploration_progress_player_idx
  on public.exploration_progress (player_id, monument_slug);

-- ── Row Level Security ──────────────────────────────────────────────────────

alter table public.players enable row level security;
alter table public.leaderboard_entries enable row level security;
alter table public.exploration_progress enable row level security;

-- Drop existing policies if they exist (to allow re-running this script)
drop policy if exists "Public read players" on public.players;
drop policy if exists "Public read leaderboard" on public.leaderboard_entries;
drop policy if exists "Public read progress" on public.exploration_progress;

-- Anyone can read players and leaderboard (public competition)
create policy "Public read players"
  on public.players for select using (true);

create policy "Public read leaderboard"
  on public.leaderboard_entries for select using (true);

create policy "Public read progress"
  on public.exploration_progress for select using (true);

-- Only server-side (service role) can insert/update — no direct client writes
-- This means all writes go through our API routes which use the service role key

-- ── Helper view: best score per player per monument ─────────────────────────
-- DROP first so re-running this script works even after column changes
-- (CREATE OR REPLACE VIEW cannot insert columns in the middle of a view).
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
