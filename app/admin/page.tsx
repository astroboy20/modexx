'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { getClientSession } from '@/lib/session-client'
import { allMonuments } from '@/lib/data/index'
import type { ParticipantSummary, MonumentOverview } from '@/lib/admin-participants'

type GameFilter = 'all' | 'quiz' | 'jigsaw' | 'both' | 'none'
type SortKey = 'lastPlayed' | 'score' | 'name' | 'registered'

const ACCENT = '#168447'
const BLUE = '#46a9d8'

function fmt(secs: number | null | undefined) {
  if (secs == null) return '—'
  const m = Math.floor(secs / 60)
  const s = secs % 60
  return `${m}m ${s}s`
}

function fmtDate(iso: string | null | undefined) {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
}

function monumentLabel(slug: string) {
  const m = allMonuments.find((x) => x.slug === slug)
  return m ? m.name.replace(/^The /, '').replace(/ Challenge$/, '') : slug
}

function GameBadge({ type, count }: { type: 'quiz' | 'jigsaw'; count: number }) {
  const jigsaw = type === 'jigsaw'
  return (
    <span style={{
      display: 'inline-block', padding: '3px 10px', borderRadius: '20px',
      fontSize: '12px', fontWeight: 600,
      background: jigsaw ? '#eff6ff' : '#f0fdf4',
      color: jigsaw ? BLUE : ACCENT,
    }}>
      {jigsaw ? 'Jigsaw' : 'Option Quiz'}{count > 1 ? ` ×${count}` : ''}
    </span>
  )
}

export default function AdminPage() {
  const router = useRouter()
  const [participants, setParticipants] = useState<ParticipantSummary[]>([])
  const [monuments, setMonuments] = useState<MonumentOverview[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [monumentFilter, setMonumentFilter] = useState('all')
  const [gameFilter, setGameFilter] = useState<GameFilter>('all')
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState<SortKey>('lastPlayed')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null)
  const [legacyFallback, setLegacyFallback] = useState(false)

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/admin/participants', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (res.status === 401 && data.adminAuthRequired) {
        router.replace('/admin/login')
        return
      }
      if (res.status === 401) { router.replace('/admin/login'); return }
      if (res.status === 403) { router.replace('/monuments'); return }
      if (!res.ok) throw new Error(data.error || `Server error (${res.status})`)
      setParticipants(data.participants || [])
      setMonuments(data.monuments || [])
      setLegacyFallback(data.gameTypeTracking === 'legacy-fallback')
      setLastRefresh(new Date())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load data')
    } finally {
      setLoading(false)
    }
  }, [router])

  useEffect(() => {
    const player = getClientSession()
    if (!player || player.userRole !== 'admin') { router.replace('/admin/login'); return }
    fetchData()
  }, [fetchData, router])

  async function logout() {
    await fetch('/api/admin/login', { method: 'DELETE' }).catch(() => {})
    setParticipants([])
    router.replace('/admin/login')
  }

  function toggleExpanded(playerId: string) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(playerId)) next.delete(playerId); else next.add(playerId)
      return next
    })
  }

  const filtered = participants
    .filter((p) => {
      if (gameFilter === 'quiz' && p.quizAttempts === 0) return false
      if (gameFilter === 'jigsaw' && p.jigsawAttempts === 0) return false
      if (gameFilter === 'both' && !(p.quizAttempts > 0 && p.jigsawAttempts > 0)) return false
      if (gameFilter === 'none' && p.hasPlayed) return false
      return true
    })
    .filter((p) => monumentFilter === 'all' || p.monuments.some((m) => m.monumentSlug === monumentFilter))
    .filter((p) => {
      if (!search) return true
      const q = search.toLowerCase()
      const vins = p.monuments.map((m) => m.votersCardNumber || '').join(' ').toLowerCase()
      return (
        p.displayName.toLowerCase().includes(q) ||
        p.playerId.toLowerCase().includes(q) ||
        vins.includes(q)
      )
    })
    .sort((a, b) => {
      if (sortBy === 'score') return b.totalScore - a.totalScore
      if (sortBy === 'name') return a.displayName.localeCompare(b.displayName)
      if (sortBy === 'registered') return b.registeredAt.localeCompare(a.registeredAt)
      return (b.lastPlayedAt || '').localeCompare(a.lastPlayedAt || '')
    })

  function exportCSV() {
    const headers = [
      'Player', 'Player ID', 'Role', 'Registered', 'Monument', 'Chapters Explored',
      'Attempts', 'Quiz Attempts', 'Jigsaw Attempts', 'Last Game', 'Cumulative Score',
      'Best Single Attempt', 'Last Correct', 'Last Time', 'Voter Card (VIN)',
      'First Played', 'Last Played', 'Total Score (all monuments)',
    ]
    const rows: (string | number)[][] = []
    for (const p of filtered) {
      if (p.monuments.length === 0) {
        rows.push([p.displayName, p.playerId, p.userRole, fmtDate(p.registeredAt), 'Not played yet', '', '', '', '', '', '', '', '', '', '', '', '', p.totalScore])
      }
      for (const m of p.monuments) {
        rows.push([
          p.displayName, p.playerId, p.userRole, fmtDate(p.registeredAt),
          monumentLabel(m.monumentSlug), m.chaptersExplored, m.attempts,
          m.quizAttempts, m.jigsawAttempts, m.lastGameType === 'jigsaw' ? 'Jigsaw' : 'Option Quiz',
          m.cumulativeScore, m.bestAttemptScore,
          m.lastGameType === 'quiz' ? `${m.lastCorrectCount}/10` : '— (jigsaw)',
          fmt(m.lastCompletionSeconds), m.votersCardNumber || '',
          fmtDate(m.firstPlayedAt), fmtDate(m.lastPlayedAt), p.totalScore,
        ])
      }
    }
    const csv = [headers, ...rows]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `modexx-participants-${new Date().toISOString().split('T')[0]}.csv`
    a.click()
  }

  const participantsOnly = participants.filter((p) => p.userRole === 'participant')
  const totalQuiz = participants.reduce((s, p) => s + p.quizAttempts, 0)
  const totalJigsaw = participants.reduce((s, p) => s + p.jigsawAttempts, 0)
  const mixedCount = participants.filter((p) => p.quizAttempts > 0 && p.jigsawAttempts > 0).length
  const withVin = participants.filter((p) => p.monuments.some((m) => m.votersCardNumber)).length

  const stats = [
    { label: 'Registered Participants', value: participantsOnly.length, color: ACCENT },
    { label: 'Played a Game', value: participants.filter((p) => p.hasPlayed).length, color: BLUE },
    { label: 'Option Quiz Attempts', value: totalQuiz, color: ACCENT },
    { label: 'Jigsaw Attempts', value: totalJigsaw, color: BLUE },
    { label: 'Played Both Games', value: mixedCount, color: '#8b5cf6' },
    { label: 'With Voter Card', value: withVin, color: '#f59e0b' },
  ]

  const selectStyle: React.CSSProperties = { padding: '8px 12px', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '14px', cursor: 'pointer', background: '#fff' }
  const thStyle: React.CSSProperties = { padding: '11px 16px', textAlign: 'left', fontWeight: 600, color: '#64748b', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.06em', whiteSpace: 'nowrap' }

  return (
    <div style={{ minHeight: '100vh', background: '#f8fafc', fontFamily: '-apple-system, BlinkMacSystemFont, sans-serif' }}>
      <div className="admin-nav" style={{
        background: '#fff', borderBottom: '1px solid #e2e8f0',
        padding: '0 24px', height: '56px',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        position: 'sticky', top: 0, zIndex: 10,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <span style={{ fontWeight: 800, fontSize: '18px' }}>
            mod<span style={{ color: ACCENT }}>exx</span><span style={{ color: ACCENT }}>.</span>
          </span>
          <span style={{ color: '#94a3b8', fontSize: '13px', fontWeight: 500 }}>Admin Dashboard</span>
        </div>
        <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
          {lastRefresh && (
            <span className="admin-updated" style={{ fontSize: '12px', color: '#94a3b8' }}>
              Updated {lastRefresh.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          <button
            onClick={() => router.push('/monuments')}
            style={{ fontSize: '13px', color: '#64748b', background: '#f1f5f9', border: 'none', borderRadius: '6px', padding: '6px 14px', cursor: 'pointer', fontWeight: 500 }}
          >
            ← Back to app
          </button>
          {(
            <button
              onClick={logout}
              style={{ fontSize: '13px', color: '#fff', background: '#ef4444', border: 'none', borderRadius: '6px', padding: '6px 14px', cursor: 'pointer', fontWeight: 500 }}
            >
              Lock admin
            </button>
          )}
        </div>
      </div>

      <div className="admin-shell" style={{ maxWidth: '1280px', margin: '0 auto', padding: '24px 16px' }}>
        <>
            <div className="admin-stats" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '14px', marginBottom: '24px' }}>
              {stats.map((s) => (
                <div key={s.label} className="admin-stat-card" style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '18px 20px' }}>
                  <p style={{ fontSize: '11px', fontWeight: 600, color: '#94a3b8', letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: '8px' }}>{s.label}</p>
                  <p className="admin-stat-value" style={{ fontSize: '26px', fontWeight: 700, color: s.color, margin: 0 }}>{s.value}</p>
                </div>
              ))}
            </div>

            {/* Platform-wide monuments overview */}
            {monuments.length > 0 && (
              <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '18px 20px', marginBottom: '24px' }}>
                <h2 style={{ margin: '0 0 4px', fontSize: '16px' }}>Monuments on the platform</h2>
                <p style={{ margin: '0 0 14px', fontSize: '12px', color: '#94a3b8' }}>
                  Organizer-created monuments will show their creator here once the creator tooling is built; until then monuments are hard-coded in the codebase.
                </p>
                <div style={{ overflowX: 'auto' }}>
                  <table className="admin-card-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', minWidth: '760px' }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
                        {['Monument', 'Created by', 'Explored by', 'Completed', 'Option Quiz', 'Jigsaw', 'With voter card', 'Total score'].map((h) => (
                          <th key={h} style={{ ...thStyle, padding: '8px 10px' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {monuments.map((m) => (
                        <tr key={m.slug} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td data-label="Monument" style={{ padding: '10px', fontWeight: 600 }}>{m.name} <span style={{ color: '#cbd5e1', fontWeight: 400, fontSize: '11px' }}>({m.slug})</span></td>
                          <td data-label="Created by" style={{ padding: '10px', color: '#64748b' }}>{m.createdBy ? `@${m.createdBy}` : 'System (hard-coded)'}</td>
                          <td data-label="Explored by" style={{ padding: '10px' }}>{m.explorers} participant{m.explorers === 1 ? '' : 's'}</td>
                          <td data-label="Completed" style={{ padding: '10px' }}>{m.completers}</td>
                          <td data-label="Option Quiz" style={{ padding: '10px' }}>{m.quizAttempts} attempt{m.quizAttempts === 1 ? '' : 's'}</td>
                          <td data-label="Jigsaw" style={{ padding: '10px' }}>{m.jigsawAttempts} attempt{m.jigsawAttempts === 1 ? '' : 's'}</td>
                          <td data-label="With voter card" style={{ padding: '10px' }}>{m.playersWithVin}</td>
                          <td data-label="Total score" style={{ padding: '10px', fontWeight: 700, color: ACCENT }}>{m.totalScore.toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {legacyFallback && (
              <p style={{ fontSize: '13px', color: '#92400e', background: '#fef3c7', border: '1px solid #fde68a', borderRadius: '8px', padding: '10px 14px', margin: '0 0 12px' }}>
                Game-type tracking is in legacy mode: run <code>supabase/migration-add-game-type.sql</code> in the
                Supabase SQL editor so new jigsaw attempts are recorded server-side. Until then every attempt shows as Option Quiz.
              </p>
            )}

            <div className="admin-toolbar" style={{
              background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px',
              padding: '14px 16px', marginBottom: '12px',
              display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center',
            }}>
              <input
                type="text"
                placeholder="🔍  Search name, player ID or VIN…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ flex: '1 1 200px', padding: '8px 12px', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '14px', outline: 'none' }}
              />
              <select value={monumentFilter} onChange={(e) => setMonumentFilter(e.target.value)} style={selectStyle}>
                <option value="all">All monuments</option>
                {allMonuments.map((m) => <option key={m.slug} value={m.slug}>{monumentLabel(m.slug)} only</option>)}
              </select>
              <select value={gameFilter} onChange={(e) => setGameFilter(e.target.value as GameFilter)} style={selectStyle}>
                <option value="all">All users</option>
                <option value="quiz">Played Option Quiz</option>
                <option value="jigsaw">Played Jigsaw</option>
                <option value="both">Played both games</option>
                <option value="none">Not played yet</option>
              </select>
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value as SortKey)} style={selectStyle}>
                <option value="lastPlayed">Latest played first</option>
                <option value="score">Highest score</option>
                <option value="name">Name A–Z</option>
                <option value="registered">Recently registered</option>
              </select>
              <button onClick={() => fetchData()} style={{ padding: '8px 14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '14px', cursor: 'pointer', fontWeight: 500 }}>
                ↻ Refresh
              </button>
              <button onClick={exportCSV} style={{ padding: '8px 16px', background: ACCENT, color: '#fff', border: 'none', borderRadius: '8px', fontSize: '14px', cursor: 'pointer', fontWeight: 600 }}>
                ↓ Export CSV
              </button>
            </div>

            <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', overflow: 'hidden' }}>
              {loading ? (
                <div style={{ padding: '60px', textAlign: 'center', color: '#94a3b8', fontSize: '14px' }}>Loading participants…</div>
              ) : error ? (
                <div style={{ padding: '60px', textAlign: 'center', color: '#ef4444', fontSize: '14px' }}>{error}</div>
              ) : filtered.length === 0 ? (
                <div style={{ padding: '60px', textAlign: 'center', color: '#94a3b8', fontSize: '14px' }}>No users match your filters.</div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table className="admin-card-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px', minWidth: '980px' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                        <th style={{ ...thStyle, width: '40px' }}>#</th>
                        <th style={thStyle}>User</th>
                        <th style={thStyle}>Games played</th>
                        <th style={thStyle}>Monuments</th>
                        <th style={thStyle}>Attempts</th>
                        <th style={thStyle}>Total score</th>
                        <th style={thStyle}>Voter card (VIN)</th>
                        <th style={thStyle}>Last played</th>
                        <th style={{ ...thStyle, width: '40px' }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((p, i) => {
                        const isOpen = expanded.has(p.playerId)
                        const latestVin = p.monuments.find((m) => m.votersCardNumber)?.votersCardNumber ?? null
                        return (
                          <React.Fragment key={p.playerId}>
                            <tr
                              style={{ borderBottom: '1px solid #f1f5f9', cursor: 'pointer' }}
                              onClick={() => toggleExpanded(p.playerId)}
                            >
                              <td className="admin-col-index" style={{ padding: '13px 16px', color: '#94a3b8', fontSize: '12px' }}>{i + 1}</td>
                              <td data-label="User" style={{ padding: '13px 16px' }}>
                                <div style={{ fontWeight: 600, color: '#111' }}>@{p.displayName}</div>
                                <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>
                                  {p.userRole} · registered {fmtDate(p.registeredAt)}
                                </div>
                                <div style={{ fontSize: '10px', color: '#cbd5e1', fontFamily: 'monospace' }}>{p.playerId}</div>
                              </td>
                              <td data-label="Games played" style={{ padding: '13px 16px' }}>
                                {p.hasPlayed ? (
                                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                                    {p.quizAttempts > 0 && <GameBadge type="quiz" count={p.quizAttempts} />}
                                    {p.jigsawAttempts > 0 && <GameBadge type="jigsaw" count={p.jigsawAttempts} />}
                                    {p.monuments[0] && (
                                      <span style={{ fontSize: '11px', color: '#94a3b8' }}>
                                        last: {p.monuments[0].lastGameType === 'jigsaw' ? 'Jigsaw' : 'Option Quiz'}
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span style={{ color: '#94a3b8', fontSize: '12px' }}>Not played yet</span>
                                )}
                              </td>
                              <td data-label="Monuments" style={{ padding: '13px 16px' }}>
                                {p.monuments.length ? (
                                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                    {p.monuments.map((m) => (
                                      <span key={m.monumentSlug} style={{ display: 'inline-block', padding: '3px 10px', borderRadius: '20px', fontSize: '12px', fontWeight: 600, background: '#f8fafc', border: '1px solid #e2e8f0', color: '#374151' }}>
                                        {monumentLabel(m.monumentSlug)} · {m.chaptersExplored} chapters
                                      </span>
                                    ))}
                                  </div>
                                ) : <span style={{ color: '#cbd5e1' }}>—</span>}
                              </td>
                              <td data-label="Attempts" style={{ padding: '13px 16px', color: '#374151' }}>{p.totalAttempts || '—'}</td>
                              <td data-label="Total score" style={{ padding: '13px 16px', fontWeight: 700, color: p.hasPlayed ? ACCENT : '#cbd5e1' }}>{p.hasPlayed ? p.totalScore : '—'}</td>
                              <td data-label="Voter card (VIN)" style={{ padding: '13px 16px' }}>
                                {latestVin ? (
                                  <span style={{ fontFamily: 'monospace', fontSize: '12px', background: '#f0fdf4', color: '#166534', padding: '3px 8px', borderRadius: '4px', letterSpacing: '0.04em' }}>{latestVin}</span>
                                ) : (
                                  <span style={{ color: '#cbd5e1', fontSize: '12px' }}>Not provided</span>
                                )}
                              </td>
                              <td data-label="Last played" style={{ padding: '13px 16px', color: '#64748b', fontSize: '12px' }}>{fmtDate(p.lastPlayedAt)}</td>
                              <td className="admin-col-toggle" style={{ padding: '13px 16px', color: '#94a3b8', fontSize: '16px' }}>{isOpen ? '▾' : '▸'}</td>
                            </tr>
                            {isOpen && (
                              <tr className="admin-detail-row" style={{ background: '#f8fafc', borderBottom: '1px solid #f1f5f9' }}>
                                <td colSpan={9} className="admin-detail-cell" style={{ padding: '16px 20px 20px 56px' }}>
                                  {p.monuments.length === 0 ? (
                                    <p style={{ margin: 0, color: '#94a3b8', fontSize: '13px' }}>This user has not played any game yet.</p>
                                  ) : (
                                    <table className="admin-detail-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                                      <thead>
                                        <tr>
                                          {['Monument', 'Chapters', 'Attempts', 'Last game', 'Cumulative', 'Best attempt', 'Last attempt', 'Voter card (VIN)', 'First played', 'Last played'].map((h) => (
                                            <th key={h} style={{ ...thStyle, padding: '6px 10px' }}>{h}</th>
                                          ))}
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {p.monuments.map((m) => (
                                          <tr key={m.monumentSlug} style={{ borderTop: '1px solid #e2e8f0' }}>
                                            <td style={{ padding: '8px 10px', fontWeight: 600 }}>{monumentLabel(m.monumentSlug)}</td>
                                            <td style={{ padding: '8px 10px' }}>{m.chaptersExplored}</td>
                                            <td style={{ padding: '8px 10px' }}>
                                              {m.quizAttempts > 0 && <>Option Quiz ×{m.quizAttempts}{m.jigsawAttempts > 0 ? ' · ' : ''}</>}
                                              {m.jigsawAttempts > 0 && <>Jigsaw ×{m.jigsawAttempts}</>}
                                            </td>
                                            <td style={{ padding: '8px 10px' }}><GameBadge type={m.lastGameType} count={1} /></td>
                                            <td style={{ padding: '8px 10px', fontWeight: 700, color: ACCENT }}>{m.cumulativeScore}</td>
                                            <td style={{ padding: '8px 10px' }}>{m.bestAttemptScore}/100</td>
                                            <td style={{ padding: '8px 10px' }}>
                                              {m.lastGameType === 'quiz' ? `${m.lastCorrectCount}/10 correct · ` : 'Jigsaw complete · '}{fmt(m.lastCompletionSeconds)}
                                            </td>
                                            <td style={{ padding: '8px 10px', fontFamily: 'monospace', fontSize: '12px' }}>{m.votersCardNumber || '—'}</td>
                                            <td style={{ padding: '8px 10px', color: '#64748b' }}>{fmtDate(m.firstPlayedAt)}</td>
                                            <td style={{ padding: '8px 10px', color: '#64748b' }}>{fmtDate(m.lastPlayedAt)}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  )}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <p style={{ fontSize: '12px', color: '#94a3b8', marginTop: '12px', textAlign: 'center' }}>
              Showing {filtered.length} of {participants.length} users · Click a row for the per-monument breakdown · Access restricted to verified platform admins
            </p>
        </>
      </div>
    </div>
  )
}
