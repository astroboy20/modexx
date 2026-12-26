# Organizer Monument Creator — Plan (not yet implemented)

Status: **planned/paused**. Today every monument is hard-coded in
`lib/data/<slug>.ts` and registered in `lib/data/index.ts`. This plan turns
monument creation into organizer tooling so an organizer can build, calibrate
and publish their own monument without code changes.

## Roles (clarified model)

| Role | Who | Can do |
|---|---|---|
| `participant` | Visitor | Explore monuments, scan hotspots, play Option Quiz / Jigsaw, appear on leaderboards |
| `organizer` | Monument owner | Create/calibrate/publish **their own** monuments; preview them in OrganizerExplore setup view |
| `admin` | Platform overseer | Everything, platform-wide: all monuments + creators, all participants/organizers, explorations, games played, scores, voter cards (`/admin`) |

Admin ≠ organizer. `admin` is provisioned via SQL only
(`supabase/migration-add-admin-role.sql`), never self-selected at signup.
Organizers keep the current self-signup choice; participants are the default.

## Target organizer experience

A distinct organizer UI at `/organizer` (guarded: signed-in `organizer` role
only; participants/admin are redirected, admins may preview read-only):

1. **My monuments** — list of monuments they created, status
   (draft / published / archived), explorer & completion counts, Edit /
   Preview / Publish actions.
2. **Create monument** — form: name, subject (person), office, scope,
   accent (green/blue), intro, portrait image upload (Supabase Storage bucket
   `monument-images`), portrait fit/position.
3. **Calibrate hotspots** — generalized from the existing `/calibrate` tool:
   the portrait is shown full-size; the organizer clicks/drags to place each
   hotspot (label, metaphor, chapter, x/y, label x/y, display order) directly
   on the image instead of editing coordinate numbers by hand. Live preview
   reuses the explore page's hotspot rendering.
4. **Stories per hotspot** — title, headline, body, date label, sources
   (title/publisher/url), editorial note, and images (one cover image plus
   per-talking-point images, uploaded to Storage).
5. **Questions** — question editor (text, options, correct index, explanation,
   difficulty) feeding both existing games; the Jigsaw uses the portrait
   image automatically, the Option Quiz draws from this pool.
6. **Preview & publish** — preview exactly as participant/organizer explore
   renders it (including the QR scanner flow and `/scan/<hotspotId>` URLs);
   publish makes the slug live everywhere (detail page, explore, scanner,
   challenge, leaderboard) with no deploy.

## Data model (proposed migration)

New `public.monuments` table (RLS: public read of published rows; writes only
via service-role API routes, organizer-scoped):

- `id uuid PK`, `slug varchar(50) unique`, `created_by uuid → players.id`
- `name, subject, office, scope, accent ('green'|'blue'), intro`
- `image_url text`, `portrait_fit ('cover'|'contain')`, `image_position text`
- `emblem_url text null`
- `hotspots jsonb`, `stories jsonb`, `questions jsonb`
  (same shapes as the current `Monument` type in `lib/data/monuments.ts`,
  so explore/scanner/quiz/jigsaw code is unchanged)
- `status ('draft'|'published'|'archived')`, `created_at`, `updated_at`

`getMonument(slug)` becomes DB-backed with the hard-coded registry as the
seed/fallback during migration: existing monuments are imported once with
`created_by = null` (shown in admin as "System (hard-coded)").

## API sketch (all organizer-scoped, DB-verified role like admin auth)

- `GET    /api/organizer/monuments` — my monuments (+ counts)
- `POST   /api/organizer/monuments` — create draft (slug validated unique)
- `GET/PATCH /api/organizer/monuments/[slug]` — own monument only
- `POST   /api/organizer/monuments/[slug]/image` — upload portrait (Storage)
- `POST   /api/organizer/monuments/[slug]/publish` — draft → published
- Admins can list/moderate all monuments (archive) via the admin APIs;
  `createdBy` in the admin monuments overview comes from `created_by`.

## Phases

1. **DB + read path** — `monuments` table, seed current hard-coded monuments,
   `getMonument` reads DB first (hard-coded fallback). No UI change.
2. **Creator UI** — `/organizer` dashboard, create form, image upload,
   generalized calibration canvas (from `/calibrate`).
3. **Content editors** — stories + questions editors, preview, publish.
4. **Admin tie-in** — `createdBy` populated in `/admin`; organizer counts
   (monuments created, explorers per monument) in the users table.

## Explicitly out of scope for now

- Changing participant explore/scan/quiz/jigsaw behaviour.
- Multi-user collaboration on one monument (single owner per monument).
- Deleting hard-coded monuments (they become seed rows).
