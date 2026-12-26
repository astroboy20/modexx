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

/**
 * GET /api/leaderboard/status?slug=tinubu
 *
 * Reports whether the signed-in player already has a voter card number
 * (VIN) on file for this monument from a previous attempt — so retakes
 * don't prompt for it again. Only a boolean is returned; the VIN itself
 * stays server-side and is reused by POST /api/leaderboard.
 */
export async function GET(req: NextRequest) {
  const player = await getSessionPlayer()
  if (!player) return NextResponse.json({ error: 'Not authenticated.' }, { status: 401 })

  const slug = req.nextUrl.searchParams.get('slug')
  if (!slug) return NextResponse.json({ error: 'Missing slug.' }, { status: 400 })

  const { data, error } = await supabaseAdmin
    .from('leaderboard_entries')
    .select('voters_card_number')
    .eq('player_id', player.id)
    .eq('monument_slug', slug)
    .not('voters_card_number', 'is', null)
    .order('completed_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) {
    console.error('Voter card status fetch error:', error)
    return NextResponse.json({ error: 'Failed to check voter card status.' }, { status: 500 })
  }

  return NextResponse.json({ hasVoterCard: Boolean(data?.voters_card_number) })
}
