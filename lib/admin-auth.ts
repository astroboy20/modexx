import { createHmac, createHash, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'

/**
 * Server-side admin authentication.
 *
 * Two independent factors are required for every admin API call:
 *  1. A signed-in *platform admin* session — verified against the database
 *     (`players.user_role = 'admin'`, provisioned via SQL, never selectable
 *     at signup), never trusting the role claimed in the cookie. Admins are
 *     distinct from organizers: organizers manage their own monument, the
 *     admin oversees the whole platform.
 *  2. An admin access code — the admin enters `ADMIN_ACCESS_CODE`
 *     (server env only) once; on success we issue an httpOnly, HMAC-signed,
 *     expiring cookie (`modexx_admin`). Without the env code, admin APIs
 *     deny access (503) rather than fail open.
 *
 * The general player session is still the unsigned display-name cookie, so
 * factor 1 alone would be forgeable by anyone who learns an admin's
 * player id. Factor 2 is what actually protects the participant data.
 */

export const ADMIN_COOKIE_NAME = 'modexx_admin'
const SESSION_COOKIE_NAME = 'modexx_session'
const ADMIN_COOKIE_MAX_AGE = 60 * 60 * 8 // 8 hours

export interface AdminPlayer {
  id: string
  displayName: string
}

function signingKey(): string | null {
  return process.env.ADMIN_SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || null
}

export function isAdminCodeConfigured(): boolean {
  return Boolean(process.env.ADMIN_ACCESS_CODE)
}

function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest()
}

/** Constant-time comparison that also tolerates different-length inputs. */
export function safeCompare(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b))
}

export function signAdminToken(playerId: string): string | null {
  const key = signingKey()
  if (!key) return null
  const payload = Buffer.from(
    JSON.stringify({ playerId, exp: Math.floor(Date.now() / 1000) + ADMIN_COOKIE_MAX_AGE }),
    'utf8',
  ).toString('base64url')
  const signature = createHmac('sha256', key).update(payload).digest('base64url')
  return `${payload}.${signature}`
}

export function verifyAdminToken(token: string | undefined): string | null {
  const key = signingKey()
  if (!key || !token) return null
  const [payload, signature] = token.split('.')
  if (!payload || !signature) return null
  const expected = createHmac('sha256', key).update(payload).digest('base64url')
  if (!safeCompare(signature, expected)) return null
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      playerId?: string
      exp?: number
    }
    if (!decoded.playerId || !decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) return null
    return decoded.playerId
  } catch {
    return null
  }
}

/**
 * Resolve the signed-in platform admin from the session cookie, verified
 * against the DB. Returns null for missing/unknown/non-admin sessions.
 * (Also used by the admin login route before issuing the access cookie.)
 */
export async function getDbPlatformAdmin(): Promise<AdminPlayer | null> {
  const cookieStore = await cookies()
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value
  if (!raw) return null

  let playerId: string | null = null
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) as { id?: string }
    playerId = parsed.id ?? null
  } catch {
    return null
  }
  if (!playerId) return null

  const { data } = await supabaseAdmin
    .from('players')
    .select('id, display_name, user_role')
    .eq('id', playerId)
    .maybeSingle()
  if (!data || data.user_role !== 'admin') return null
  return { id: data.id, displayName: data.display_name }
}

export type AdminGateResult =
  | { ok: true; player: AdminPlayer }
  | { ok: false; response: NextResponse }

/** Full gate for admin data APIs: DB platform-admin session + admin access cookie. */
export async function requireAdmin(): Promise<AdminGateResult> {
  if (!isAdminCodeConfigured()) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Admin access is not configured. Set ADMIN_ACCESS_CODE on the server.', code: 'admin_not_configured' },
        { status: 503 },
      ),
    }
  }

  const player = await getDbPlatformAdmin()
  if (!player) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Admin sign-in required.', code: 'admin_required' }, { status: 401 }),
    }
  }

  const cookieStore = await cookies()
  const tokenPlayerId = verifyAdminToken(cookieStore.get(ADMIN_COOKIE_NAME)?.value)
  if (!tokenPlayerId || tokenPlayerId !== player.id) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Admin access code required.', code: 'admin_auth_required', adminAuthRequired: true },
        { status: 401 },
      ),
    }
  }

  return { ok: true, player }
}

export function setAdminCookie(res: NextResponse, token: string): void {
  res.cookies.set(ADMIN_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: ADMIN_COOKIE_MAX_AGE,
    secure: process.env.NODE_ENV === 'production',
  })
}

export function clearAdminCookie(res: NextResponse): void {
  res.cookies.set(ADMIN_COOKIE_NAME, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 })
}
