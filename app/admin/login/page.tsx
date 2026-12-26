'use client'

import React, { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { getClientSession } from '@/lib/session-client'

const ACCENT = '#168447'

/**
 * Dedicated admin login screen (/admin/login) — self-contained.
 *
 * Enter the platform admin display name + the server ADMIN_ACCESS_CODE:
 * POST /api/admin/login verifies both against the DB (role must be
 * 'admin', provisioned via SQL) and sets the session + signed admin
 * cookies, then we continue to /admin. No trip through /signin needed.
 * This route is exempt from the session proxy so signed-out admins
 * reach this screen directly.
 */
export default function AdminLoginPage() {
  const router = useRouter()
  const [displayName, setDisplayName] = useState('')
  const [signedInAs, setSignedInAs] = useState('')
  const [ready, setReady] = useState(false)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [verifying, setVerifying] = useState(false)

  useEffect(() => {
    const player = getClientSession()
    if (player) {
      setDisplayName(player.displayName)
      setSignedInAs(`${player.userRole} @${player.displayName}`)
    }

    // Already fully unlocked (valid admin cookie)? Skip straight to /admin.
    if (player?.userRole === 'admin') {
      fetch('/api/admin/participants', { cache: 'no-store' })
        .then((res) => {
          if (res.ok) router.replace('/admin')
          else setReady(true)
        })
        .catch(() => setReady(true))
    } else {
      setReady(true)
    }
  }, [router])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setVerifying(true)
    setError('')
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code.trim(), displayName: displayName.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || 'Incorrect admin credentials.')
        return
      }
      router.replace('/admin')
    } catch {
      setError('Could not verify your credentials. Try again.')
    } finally {
      setVerifying(false)
    }
  }

  if (!ready) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#f8fafc' }}>
        <span className="spinner spinner--lg" aria-label="Loading…" />
      </div>
    )
  }

  const inputStyle: React.CSSProperties = {
    width: '100%', boxSizing: 'border-box', padding: '11px 14px',
    border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '15px',
    outline: 'none', marginBottom: '10px',
  }

  return (
    <div style={{ minHeight: '100vh', background: '#f8fafc', fontFamily: '-apple-system, BlinkMacSystemFont, sans-serif', padding: '24px 16px' }}>
      <form
        className="admin-login-form"
        onSubmit={submit}
        style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '36px 32px', maxWidth: '440px', margin: '48px auto', textAlign: 'center' }}
      >
        <Link href="/monuments" style={{ display: 'block', fontWeight: 800, fontSize: '18px', color: '#111', textDecoration: 'none', marginBottom: '18px' }}>
          mod<span style={{ color: ACCENT }}>exx</span><span style={{ color: ACCENT }}>.</span>
        </Link>
        <p style={{ fontSize: '28px', margin: '0 0 8px' }}>🔒</p>
        <h1 style={{ margin: '0 0 8px', fontSize: '20px' }}>Admin login</h1>
        <p style={{ color: '#64748b', fontSize: '14px', lineHeight: 1.6, margin: '0 0 20px' }}>
          Sign in with your platform admin display name and the server access code
          (<code>ADMIN_ACCESS_CODE</code>) to continue to the dashboard.
          {signedInAs && (
            <><br /><span style={{ fontSize: '12px' }}>Currently signed in as {signedInAs} — enter the admin account to switch.</span></>
          )}
        </p>
        <input
          type="text"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          placeholder="Admin display name"
          autoComplete="off"
          autoFocus
          style={inputStyle}
        />
        <input
          type="password"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Admin access code"
          style={inputStyle}
        />
        {error && <p style={{ color: '#ef4444', fontSize: '13px', margin: '0 0 10px' }}>{error}</p>}
        <button
          type="submit"
          disabled={verifying || !code.trim() || !displayName.trim()}
          style={{ width: '100%', padding: '11px 16px', background: ACCENT, color: '#fff', border: 'none', borderRadius: '8px', fontSize: '14px', cursor: 'pointer', fontWeight: 600, opacity: verifying || !code.trim() || !displayName.trim() ? 0.6 : 1 }}
        >
          {verifying ? 'Signing in…' : 'Sign in to admin'}
        </button>
        <p style={{ marginTop: '16px', marginBottom: 0 }}>
          <Link href="/monuments" style={{ fontSize: '13px', color: '#64748b' }}>← Back to the app</Link>
        </p>
      </form>
    </div>
  )
}
