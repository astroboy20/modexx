-- ============================================================
-- Modexx — Add the platform 'admin' role (separate from organizer)
-- Run in Supabase SQL Editor (idempotent, safe to re-run).
--
-- Roles:
--   participant — explores monuments, plays the games
--   organizer   — sets up / calibrates their own monument (creator tooling)
--   admin       — platform overseer: all monuments, creators, participants,
--                 organizers, explorations, games, scores, voter cards.
--                 Admin accounts are NOT self-registerable at signup;
--                 provision one with the UPDATE at the bottom of this file.
-- ============================================================

do $$
declare
  r record;
begin
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.players'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%user_role%'
  loop
    execute 'alter table public.players drop constraint ' || quote_ident(r.conname);
  end loop;
end $$;

alter table public.players
  add constraint players_user_role_check
  check (user_role in ('participant', 'organizer', 'admin'));

-- ── Provision the (single) platform admin account ──────────────────────────
-- Replace the name with the display name of the account that will oversee
-- the platform, then sign out and back in so the session cookie picks up
-- the new role:
--
--   update public.players
--   set user_role = 'admin'
--   where display_name_key = lower('YourDisplayName');
