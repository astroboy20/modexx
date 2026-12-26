import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import {
  getDbPlatformAdmin,
  isAdminCodeConfigured,
  safeCompare,
  signAdminToken,
  setAdminCookie,
  clearAdminCookie,
} from '@/lib/admin-auth'

const SESSION_COOKIE_NAME = 'modexx_session'
const SESSION_COOKIE_MAX_AGE = 60 * 60 * 24 * 30 // mirror /api/auth

/**
 * POST /api/admin/login — dedicated admin sign-in in one step.
 *
 * Body: { code: string, displayName?: string }
 *
 * Identity resolution (DB-authoritative, role must be 'admin'):
 *  - displayName given  → look the player up by display name (the
 *    /admin/login screen collects it directly, so admins never have to
 *    bounce through the main /signin page first).
 *  - displayName omitted → fall back to the existing session cookie.
 *
 * On success sets BOTH the regular session cookie (same format as
 * /api/auth, JS-readable so client guards can read the role) and the
 * signed httpOnly admin access cookie.
 */
export async function POST(req: NextRequest) {
  if (!isAdminCodeConfigured()) {
    return NextResponse.json(
      { error: 'Admin access is not configured. Set ADMIN_ACCESS_CODE on the server.' },
      { status: 503 },
    )
  }

  let body: { code?: string; displayName?: string }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 })
  }

  // Always run the code comparison (constant-time) before responding.
  const codeOk = Boolean(body.code) && safeCompare(body.code ?? '', process.env.ADMIN_ACCESS_CODE ?? '')

  let admin: { id: string; displayName: string } | null = null

  const name = body.displayName?.trim()
  if (name) {
    const { data } = await supabaseAdmin
      .from('players')
      .select('id, display_name, user_role')
      .eq('display_name_key', name.toLowerCase())
      .maybeSingle()
    if (data && data.user_role === 'admin') {
      admin = { id: data.id, displayName: data.display_name }
    }
  } else {
    admin = await getDbPlatformAdmin()
  }

  if (!admin) {
    return NextResponse.json(
      { error: 'Admin sign-in required. Sign in with the display name of a platform admin account.' },
      { status: 401 },
    )
  }
  if (!codeOk) {
    return NextResponse.json({ error: 'Incorrect admin access code.' }, { status: 401 })
  }

  const token = signAdminToken(admin.id)
  if (!token) {
    return NextResponse.json({ error: 'Server signing key is not configured.' }, { status: 503 })
  }

  const res = NextResponse.json({ ok: true, displayName: admin.displayName })

  // Regular session cookie (identical format to /api/auth so the rest of
  // the app's client guards read the admin role correctly).
  const sessionValue = Buffer.from(
    JSON.stringify({ id: admin.id, displayName: admin.displayName, userRole: 'admin' }),
    'utf8',
  ).toString('base64')
  res.cookies.set(SESSION_COOKIE_NAME, sessionValue, {
    httpOnly: false,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_COOKIE_MAX_AGE,
    secure: process.env.NODE_ENV === 'production',
  })

  setAdminCookie(res, token)
  return res
}

/** DELETE /api/admin/login — sign out of the admin area. */
export async function DELETE() {
  const res = NextResponse.json({ ok: true })
  clearAdminCookie(res)
  return res
}
