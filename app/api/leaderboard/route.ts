import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { supabaseAdmin } from '@/lib/supabase'

const COOKIE_NAME = 'modexx_session'

async function getSessionPlayer() {
  const cookieStore = await cookies()
  const raw = cookieStore.get(COOKIE_NAME)?.value
  if (!raw) return null
  try {
    return JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) as { id: string; displayName: string }
  } catch {
    return null
  }
}

// ── GET /api/leaderboard?slug=tinubu 
// Returns the top 20 entries for a monument, ranked by score

export async function GET(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get('slug')
  if (!slug) return NextResponse.json({ error: 'Missing slug.' }, { status: 400 })

  const baseSelect = 'id, player_id, monument_slug, display_name, score, correct_count, completion_seconds, completed_at'
  let query = supabaseAdmin
    .from('leaderboard_best')
    .select(`${baseSelect}, game_type`)
    .eq('monument_slug', slug)
  const { data, error } = await query
    .order('score', { ascending: false })
    .order('correct_count', { ascending: false })
    .order('completion_seconds', { ascending: true })
    .limit(20)

  if (error) {
    // View may predate the game_type migration — retry without the column.
    const legacy = await supabaseAdmin
      .from('leaderboard_best')
      .select(baseSelect)
      .eq('monument_slug', slug)
      .order('score', { ascending: false })
      .order('correct_count', { ascending: false })
      .order('completion_seconds', { ascending: true })
      .limit(20)
    if (legacy.error) {
      console.error('Leaderboard fetch error:', legacy.error)
      return NextResponse.json({ error: 'Failed to load leaderboard.' }, { status: 500 })
    }
    return NextResponse.json({
      entries: (legacy.data ?? []).map((e) => ({ ...e, game_type: 'quiz' })),
    })
  }

  return NextResponse.json({ entries: data ?? [] })
}

// ── POST /api/leaderboard 
// Submits a quiz result and upserts the leaderboard entry

export async function POST(req: NextRequest) {
  const player = await getSessionPlayer()
  if (!player) {
    return NextResponse.json({ error: 'Not authenticated.' }, { status: 401 })
  }

  let body: {
    monumentSlug?: string
    score?: number
    correctCount?: number
    completionSeconds?: number
    votersCardNumber?: string
    gameType?: string
  }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 })
  }

  const { monumentSlug, score, correctCount, completionSeconds, votersCardNumber, gameType } = body

  // Which game produced this attempt. Defaults to 'quiz' for older clients;
  // each attempt row records its own type, so mixed quiz→jigsaw histories
  // are preserved per attempt (see supabase/migration-add-game-type.sql).
  const resolvedGameType: 'quiz' | 'jigsaw' = gameType === 'jigsaw' ? 'jigsaw' : 'quiz'
  if (gameType !== undefined && resolvedGameType !== gameType) {
    return NextResponse.json({ error: 'Invalid gameType.' }, { status: 400 })
  }

  // Validate — each attempt scores max 100 (10 questions × 10 pts)
  if (!monumentSlug) return NextResponse.json({ error: 'Missing monumentSlug.' }, { status: 400 })
  if (typeof score !== 'number' || score < 0 || score > 100)
    return NextResponse.json({ error: 'Invalid score.' }, { status: 400 })
  if (typeof correctCount !== 'number' || correctCount < 0 || correctCount > 10)
    return NextResponse.json({ error: 'Invalid correctCount.' }, { status: 400 })
  if (typeof completionSeconds !== 'number' || completionSeconds < 0)
    return NextResponse.json({ error: 'Invalid completionSeconds.' }, { status: 400 })

  // Fetch current cumulative score for this player+monument
  const { data: existing } = await supabaseAdmin
    .from('leaderboard_entries')
    .select('score, attempt_number')
    .eq('player_id', player.id)
    .eq('monument_slug', monumentSlug)
    .order('attempt_number', { ascending: false })
    .limit(1)
    .maybeSingle()

  const previousTotal = existing?.score ?? 0
  const nextAttemptNumber = (existing?.attempt_number ?? 0) + 1

  // Guard: max 10 retakes, max cumulative 1000
  if (nextAttemptNumber > 10) {
    return NextResponse.json({ error: 'Maximum retakes reached.' }, { status: 400 })
  }

  const cumulativeScore = Math.min(previousTotal + score, 1000)

  // Reuse the VIN already on file for this monument (retakes shouldn't
  // re-prompt). The client only asks for a VIN when none exists on file.
  let resolvedVotersCardNumber = votersCardNumber || null
  if (!resolvedVotersCardNumber) {
    const { data: prev } = await supabaseAdmin
      .from('leaderboard_entries')
      .select('voters_card_number')
      .eq('player_id', player.id)
      .eq('monument_slug', monumentSlug)
      .not('voters_card_number', 'is', null)
      .order('completed_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    resolvedVotersCardNumber = prev?.voters_card_number ?? null
  }

  // Always insert — the view handles best score display
  const entryRow = {
    player_id: player.id,
    monument_slug: monumentSlug,
    display_name: player.displayName,
    voters_card_number: resolvedVotersCardNumber,
    score: cumulativeScore,          // cumulative total stored
    correct_count: correctCount,
    completion_seconds: completionSeconds,
    attempt_number: nextAttemptNumber,
  }

  let { data: entry, error } = await supabaseAdmin
    .from('leaderboard_entries')
    .insert({ ...entryRow, game_type: resolvedGameType })
    .select('id')
    .single()

  if (error && /game_type|column/i.test(error.message ?? '')) {
    // Migration not run yet: still record the attempt (type defaults to quiz
    // in the DB) rather than losing the score.
    console.warn('game_type column missing — run supabase/migration-add-game-type.sql. Inserting without it.')
    ;({ data: entry, error } = await supabaseAdmin
      .from('leaderboard_entries')
      .insert(entryRow)
      .select('id')
      .single())
  }

  if (error || !entry) {
    console.error('Leaderboard insert error:', error)
    return NextResponse.json({ error: 'Failed to save score.' }, { status: 500 })
  }

  return NextResponse.json({ ok: true, entryId: entry.id, cumulativeScore, attemptNumber: nextAttemptNumber })
}
