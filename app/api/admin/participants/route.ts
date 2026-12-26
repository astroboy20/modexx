import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { requireAdmin } from '@/lib/admin-auth'
import {
  aggregateParticipants,
  aggregateMonuments,
  type RawEntry,
  type RawPlayer,
  type RawProgress,
} from '@/lib/admin-participants'
import { allMonuments } from '@/lib/data/index'

const ENTRY_COLUMNS_WITH_GAME = `
  id, player_id, display_name, monument_slug, game_type,
  score, correct_count, completion_seconds, attempt_number,
  voters_card_number, completed_at
`
const ENTRY_COLUMNS_LEGACY = `
  id, player_id, display_name, monument_slug,
  score, correct_count, completion_seconds, attempt_number,
  voters_card_number, completed_at
`

/**
 * GET /api/admin/participants
 *
 * Requires BOTH a DB-verified platform-admin session (role 'admin',
 * distinct from 'organizer') and the signed admin cookie
 * (see lib/admin-auth.ts). Returns one aggregated record per registered
 * player, including which game(s) they played per monument — e.g. a user
 * whose first attempt was the Option Quiz and second the Jigsaw reports
 * quizAttempts: 1, jigsawAttempts: 1, lastGameType: 'jigsaw'.
 *
 * If the game_type migration (supabase/migration-add-game-type.sql) has not
 * been run yet, entries fall back to 'quiz' (all pre-jigsaw entries were).
 */
export async function GET() {
  const gate = await requireAdmin()
  if (!gate.ok) return gate.response

  const { data: playersData, error: playersError } = await supabaseAdmin
    .from('players')
    .select('id, display_name, user_role, created_at')
    .order('created_at', { ascending: false })

  if (playersError) {
    console.error('Admin players fetch error:', playersError)
    return NextResponse.json({ error: 'Failed to load participants.' }, { status: 500 })
  }

  let entries: RawEntry[] = []
  let gameTypeTracking: 'live' | 'legacy-fallback' = 'live'

  const withGame = await supabaseAdmin
    .from('leaderboard_entries')
    .select(ENTRY_COLUMNS_WITH_GAME)
    .order('completed_at', { ascending: true })

  if (withGame.error) {
    // Most likely the game_type migration hasn't run yet — retry legacy shape.
    gameTypeTracking = 'legacy-fallback'
    const legacy = await supabaseAdmin
      .from('leaderboard_entries')
      .select(ENTRY_COLUMNS_LEGACY)
      .order('completed_at', { ascending: true })
    if (legacy.error) {
      console.error('Admin entries fetch error:', legacy.error)
      return NextResponse.json({ error: 'Failed to load participants.' }, { status: 500 })
    }
    entries = (legacy.data ?? []).map((e) => ({ ...(e as RawEntry), game_type: 'quiz' }))
  } else {
    entries = (withGame.data ?? []) as RawEntry[]
  }

  const { data: progressData } = await supabaseAdmin
    .from('exploration_progress')
    .select('player_id, monument_slug, hotspot_id')

  const playerRows = (playersData ?? []) as RawPlayer[]
  const progressRows = (progressData ?? []) as RawProgress[]
  const participants = aggregateParticipants(playerRows, entries, progressRows)

  // Platform-wide monument overview: who created it (null while monuments
  // are hard-coded), how many people explored/completed it, and the
  // quiz-vs-jigsaw attempt split.
  const monuments = aggregateMonuments(
    allMonuments.map((m) => ({ slug: m.slug, name: m.name })),
    entries,
    progressRows,
  )

  return NextResponse.json({
    participants,
    monuments,
    generatedAt: new Date().toISOString(),
    gameTypeTracking,
  })
}
