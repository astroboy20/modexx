'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, ArrowRight, CheckCircle2, Clock, Eye, EyeOff, Puzzle, RotateCcw, RotateCw, Trophy, AlertTriangle } from 'lucide-react'
import { toast } from 'sonner'
import { getMonument } from '@/lib/data/index'
import type { Monument } from '@/lib/data/index'
import {
  getActiveAttempt,
  saveAttempt,
  addToHistory,
  clearActiveAttempt,
  generateId,
  getAttemptCount,
  getAttemptHistory,
  getExploredHotspots,
  getAttemptGameType,
  type QuizAttempt,
  type JigsawAttemptStats,
} from '@/lib/storage'
import { getClientSession } from '@/lib/session-client'
import { MAX_ATTEMPTS } from '@/lib/quiz'
import {
  JIGSAW_COLS,
  JIGSAW_ROWS,
  JIGSAW_PIECES,
  JIGSAW_MISTAKE_PENALTY,
  JIGSAW_HINT_PENALTY,
  JIGSAW_ROTATE_PENALTY,
  calculateJigsawScore,
  shuffledPieceIds,
  shuffledRotations,
  clampBoardAspect,
  pieceSliceStyle,
  rotatedPieceSliceStyle,
  formatClock,
  type PieceRotation,
} from '@/lib/jigsaw'
import SiteHeader from '@/components/SiteHeader'

const EMPTY_STATS: JigsawAttemptStats = {
  cols: JIGSAW_COLS,
  rows: JIGSAW_ROWS,
  pieces: JIGSAW_PIECES,
  mistakes: 0,
  hints: 0,
  placedIds: [],
  rotations: {},
  rotationsUsed: 0,
}

function freshRotations(): Record<number, number> {
  const out: Record<number, number> = {}
  shuffledRotations().forEach((r, id) => { out[id] = r })
  return out
}

interface DragPos { pieceId: number; x: number; y: number; width: number; height: number }
interface CompletedInfo { score: number; completionSeconds: number }

export default function JigsawPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = React.use(params)
  const router = useRouter()

  const [monument, setMonument] = useState<Monument | null>(null)
  const [ready, setReady] = useState(false)
  const [startedAt, setStartedAt] = useState<string>('')
  const [stats, setStats] = useState<JigsawAttemptStats>(EMPTY_STATS)
  const [trayOrder, setTrayOrder] = useState<number[]>([])
  const [selectedPiece, setSelectedPiece] = useState<number | null>(null)
  const [dragPos, setDragPos] = useState<DragPos | null>(null)
  const [dragSrcId, setDragSrcId] = useState<number | null>(null)
  const [wrongSlot, setWrongSlot] = useState<number | null>(null)
  const [wrongPiece, setWrongPiece] = useState<number | null>(null)
  const [showPreview, setShowPreview] = useState(false)
  const [naturalAspect, setNaturalAspect] = useState(0.75)
  const [now, setNow] = useState(() => Date.now())
  const [completedInfo, setCompletedInfo] = useState<CompletedInfo | null>(null)
  const [showVoterCardModal, setShowVoterCardModal] = useState(false)
  const [votersCardNumber, setVotersCardNumber] = useState('')
  const [userRole, setUserRole] = useState<'participant' | 'organizer' | 'admin'>('participant')
  const [submitting, setSubmitting] = useState(false)

  const requiresVoterCard = !['oyebanji', 'ekiti-logo'].includes(slug)

  const attemptRef = useRef<QuizAttempt | null>(null)
  const statsRef = useRef<JigsawAttemptStats>(EMPTY_STATS)
  const boardRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{ pieceId: number; startX: number; startY: number; moved: boolean; width: number; height: number } | null>(null)
  const dragCleanupRef = useRef<(() => void) | null>(null)
  const wrongTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const completedRef = useRef(false)
  const claimedRef = useRef(false)
  const selectedRef = useRef<number | null>(null)

  // ── Persistence helpers ──────────────────────────────────────────────────
  const persistStats = useCallback((next: JigsawAttemptStats) => {
    statsRef.current = next
    setStats(next)
    if (attemptRef.current) {
      const updated = { ...attemptRef.current, gameType: 'jigsaw' as const, jigsaw: next }
      attemptRef.current = updated
      saveAttempt(updated)
    }
  }, [])

  const flashWrong = useCallback((slot: number, pieceId: number) => {
    setWrongSlot(slot)
    setWrongPiece(pieceId)
    if (wrongTimerRef.current) clearTimeout(wrongTimerRef.current)
    wrongTimerRef.current = setTimeout(() => { setWrongSlot(null); setWrongPiece(null) }, 520)
  }, [])

  // ── Completion ───────────────────────────────────────────────────────────
  const finishPuzzle = useCallback((finalStats: JigsawAttemptStats) => {
    if (completedRef.current || !attemptRef.current || !monument) return
    completedRef.current = true

    const nowDate = new Date()
    const completionSeconds = Math.max(1, Math.round((nowDate.getTime() - new Date(attemptRef.current.startedAt).getTime()) / 1000))
    const score = calculateJigsawScore(finalStats.mistakes, finalStats.hints, finalStats.rotationsUsed ?? 0)

    const completed: QuizAttempt = {
      ...attemptRef.current,
      gameType: 'jigsaw',
      jigsaw: finalStats,
      assignedQuestionIds: [],
      answers: {},
      submittedAt: nowDate.toISOString(),
      score,
      correctCount: 10, // puzzle fully assembled — keeps the shared leaderboard schema (0–10) valid
      status: 'completed',
    }
    attemptRef.current = completed
    saveAttempt(completed)
    if (!getAttemptHistory(slug).some((a) => a.id === completed.id)) {
      addToHistory(completed)
    }
    setCompletedInfo({ score, completionSeconds })
    toast.success('Puzzle complete!')
  }, [monument, slug])

  // Rotate a tray piece 90° clockwise (double-tap / double-click, or the
  // Rotate button when selected). The first time a piece is rotated it
  // costs JIGSAW_ROTATE_PENALTY points — orientation has to be earned.
  const rotatePiece = useCallback((pieceId: number) => {
    if (completedRef.current) return
    const current = statsRef.current
    if (current.placedIds.includes(pieceId)) return
    const rotations = { ...(current.rotations ?? {}) }
    const currentDeg = rotations[pieceId] ?? 0
    rotations[pieceId] = (currentDeg + 90) % 360
    const alreadyCounted = (current.rotationsUsed ?? 0) > 0 && (current.rotations?.[pieceId] ?? 0) !== 0
    persistStats({
      ...current,
      rotations,
      rotationsUsed: alreadyCounted ? current.rotationsUsed : (current.rotationsUsed ?? 0) + 1,
    })
  }, [persistStats])

  // Try to place `pieceId` into `slot` (slot index === correct piece id).
  // A piece only snaps in when it is upright (rotation 0) AND in its slot.
  const attemptPlace = useCallback((pieceId: number, slot: number) => {
    if (completedRef.current) return
    const current = statsRef.current
    if (current.placedIds.includes(pieceId) || current.placedIds.includes(slot)) return

    const upright = (current.rotations?.[pieceId] ?? 0) === 0
    if (pieceId === slot && upright) {
      const next: JigsawAttemptStats = { ...current, placedIds: [...current.placedIds, pieceId] }
      selectedRef.current = null
      setSelectedPiece(null)
      persistStats(next)
      if (next.placedIds.length >= JIGSAW_PIECES) finishPuzzle(next)
    } else {
      persistStats({ ...current, mistakes: current.mistakes + 1 })
      flashWrong(slot, pieceId)
    }
  }, [persistStats, flashWrong, finishPuzzle])

  const toggleSelect = useCallback((pieceId: number) => {
    if (completedRef.current) return
    setSelectedPiece((prev) => {
      const next = prev === pieceId ? null : pieceId
      selectedRef.current = next
      return next
    })
  }, [])

  // ── Init ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    const player = getClientSession()
    if (!player) { router.replace(`/signin?redirect=/challenge/${slug}/jigsaw`); return }
    if (player.userRole !== 'participant') { router.replace(`/monuments/${slug}/explore`); return }

    const m = getMonument(slug)
    if (!m) { router.replace('/monuments'); return }

    // Jigsaw unlocks only after every chapter is explored (same gate as instructions).
    if (getExploredHotspots(slug).length < m.hotspots.length) {
      router.replace(`/challenge/${slug}/instructions`)
      return
    }
    if (getAttemptCount(slug) >= MAX_ATTEMPTS) {
      router.replace(`/challenge/${slug}/instructions`)
      return
    }

    setUserRole(player.userRole)

    const existing = getActiveAttempt(slug)
    let attempt: QuizAttempt
    let initialStats: JigsawAttemptStats = EMPTY_STATS

    if (existing?.status === 'completed') {
      if (!getAttemptHistory(slug).some((a) => a.id === existing.id)) addToHistory(existing)
      clearActiveAttempt(slug)
    }

    if (existing?.status === 'in_progress' && getAttemptGameType(existing) === 'jigsaw' && existing.jigsaw) {
      // Resume an unfinished puzzle: keep placed pieces/score/orientations,
      // re-shuffle the tray order of what is left. Legacy 12-piece attempts
      // (saved before the 48-piece upgrade) restart fresh at the new size.
      if (existing.jigsaw.pieces === JIGSAW_PIECES) {
        attempt = existing
        const saved = existing.jigsaw
        initialStats = {
          ...EMPTY_STATS,
          ...saved,
          rotationsUsed: saved.rotationsUsed ?? 0,
          rotations: saved.rotations ?? freshRotations(),
        }
        setTrayOrder(shuffledPieceIds().filter((id) => !initialStats.placedIds.includes(id)))
      } else {
        clearActiveAttempt(slug)
        attempt = existing
        initialStats = { ...EMPTY_STATS, rotations: freshRotations() }
        const freshAttempt: QuizAttempt = { ...attempt, jigsaw: initialStats }
        attemptRef.current = freshAttempt
        saveAttempt(freshAttempt)
        setTrayOrder(shuffledPieceIds())
      }
    } else {
      if (existing?.status === 'in_progress') clearActiveAttempt(slug) // abandoned quiz attempt
      attempt = {
        id: generateId(),
        monumentSlug: slug,
        playerId: player.id,
        assignedQuestionIds: [],
        answers: {},
        startedAt: new Date().toISOString(),
        submittedAt: null,
        score: 0,
        correctCount: 0,
        status: 'in_progress',
        attemptNumber: getAttemptCount(slug) + 1,
        gameType: 'jigsaw',
        jigsaw: { ...EMPTY_STATS, rotations: freshRotations() },
      }
      saveAttempt(attempt)
      setTrayOrder(shuffledPieceIds())
    }

    attemptRef.current = attempt
    statsRef.current = initialStats
    setStats(initialStats)
    setStartedAt(attempt.startedAt)
    setMonument(m)
    setReady(true)
  }, [slug, router])

  // Portrait aspect for the board (falls back to 3:4 until/unless it loads).
  useEffect(() => {
    if (!monument) return
    const img = new Image()
    img.onload = () => { if (img.naturalWidth && img.naturalHeight) setNaturalAspect(img.naturalWidth / img.naturalHeight) }
    img.onerror = () => setNaturalAspect(0.75)
    img.src = monument.image
  }, [monument])

  // Clock
  useEffect(() => {
    if (!ready || completedInfo) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [ready, completedInfo])

  // Remove any dangling drag listeners on unmount.
  useEffect(() => () => { dragCleanupRef.current?.() }, [])

  // ── Score submission (shared leaderboard pipeline) ───────────────────────
  const submitScore = useCallback(async (voterCard?: string) => {
    if (!attemptRef.current || !monument || !completedInfo || claimedRef.current) return
    claimedRef.current = true
    setSubmitting(true)
    const player = getClientSession()

    try {
      const res = await fetch('/api/leaderboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          monumentSlug: monument.slug,
          gameType: 'jigsaw',
          score: completedInfo.score,
          correctCount: 10,
          completionSeconds: completedInfo.completionSeconds,
          votersCardNumber: userRole === 'participant' ? voterCard : undefined,
        }),
      })
      if (!res.ok) throw new Error('leaderboard')
      if (player) {
        const { getWebSocketClient } = await import('@/lib/websocket')
        const ws = getWebSocketClient(player.id, player.displayName)
        if (!ws.isConnected()) await ws.connect().catch(() => {})
        ws.sendLeaderboardUpdate(monument.slug, { displayName: player.displayName, score: completedInfo.score, correctCount: 10 })
        ws.sendQuizSubmission(monument.slug, completedInfo.score, 10)
      }
    } catch {
      toast.error('Score saved locally, but failed to post to leaderboard.')
    }
    router.push(`/challenge/${monument.slug}/results`)
  }, [monument, completedInfo, userRole, router])

  async function handleClaim() {
    if (userRole === 'participant' && requiresVoterCard) {
      // Retakes reuse the VIN already on file for this monument — only
      // prompt when the player has never submitted one.
      let hasVin = false
      try {
        const res = await fetch(`/api/leaderboard/status?slug=${slug}`, { cache: 'no-store' })
        if (res.ok) hasVin = Boolean((await res.json()).hasVoterCard)
      } catch { /* fall through to the prompt */ }
      if (hasVin) {
        void submitScore(undefined)
      } else {
        setShowVoterCardModal(true)
      }
    } else {
      void submitScore(undefined)
    }
  }

  // ── Drag & drop (Pointer Events: mouse + touch + pen in one model) ──────
  function onPiecePointerDown(e: React.PointerEvent<HTMLButtonElement>, pieceId: number) {
    if (completedRef.current || statsRef.current.placedIds.includes(pieceId)) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()

    const rect = boardRef.current?.getBoundingClientRect()
    dragRef.current = {
      pieceId,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      width: rect ? rect.width / JIGSAW_COLS : 120,
      height: rect ? rect.height / JIGSAW_ROWS : 120,
    }

    // Lock page + tray scrolling while a piece is being dragged so small
    // pieces never fight the scroll gesture (restored in onEnd).
    const prevBodyOverflow = document.body.style.overflow
    const prevHtmlOverflow = document.documentElement.style.overflow

    const onMove = (ev: PointerEvent) => {
      const d = dragRef.current
      if (!d) return
      if (!d.moved && Math.hypot(ev.clientX - d.startX, ev.clientY - d.startY) > 7) {
        d.moved = true
        document.body.style.overflow = 'hidden'
        document.documentElement.style.overflow = 'hidden'
      }
      if (d.moved) {
        setDragPos({ pieceId: d.pieceId, x: ev.clientX, y: ev.clientY, width: d.width, height: d.height })
        setDragSrcId(d.pieceId)
      }
    }
    const onEnd = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
      dragCleanupRef.current = null
      document.body.style.overflow = prevBodyOverflow
      document.documentElement.style.overflow = prevHtmlOverflow
      const d = dragRef.current
      dragRef.current = null
      setDragPos(null)
      setDragSrcId(null)
      if (!d || ev.type === 'pointercancel') return
      if (!d.moved) { toggleSelect(d.pieceId); return }
      if (ev.type !== 'pointerup') return
      const board = boardRef.current?.getBoundingClientRect()
      if (!board) return
      if (ev.clientX < board.left || ev.clientX > board.right || ev.clientY < board.top || ev.clientY > board.bottom) return
      const col = Math.min(JIGSAW_COLS - 1, Math.max(0, Math.floor(((ev.clientX - board.left) / board.width) * JIGSAW_COLS)))
      const row = Math.min(JIGSAW_ROWS - 1, Math.max(0, Math.floor(((ev.clientY - board.top) / board.height) * JIGSAW_ROWS)))
      attemptPlace(d.pieceId, row * JIGSAW_COLS + col)
    }
    dragCleanupRef.current = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
  }

  function handleSlotTap(slot: number) {
    const piece = selectedRef.current
    if (piece == null || completedRef.current) return
    attemptPlace(piece, slot)
  }

  function togglePreview() {
    if (!showPreview && !completedRef.current) {
      persistStats({ ...statsRef.current, hints: statsRef.current.hints + 1 })
    }
    setShowPreview((v) => !v)
  }

  function handleRestart() {
    if (completedRef.current || !attemptRef.current) return
    const nowIso = new Date().toISOString()
    const freshStats: JigsawAttemptStats = { ...EMPTY_STATS, rotations: freshRotations() }
    const fresh: QuizAttempt = {
      ...attemptRef.current,
      startedAt: nowIso,
      jigsaw: freshStats,
      status: 'in_progress',
      submittedAt: null,
    }
    attemptRef.current = fresh
    saveAttempt(fresh)
    statsRef.current = freshStats
    setStats(freshStats)
    setStartedAt(nowIso)
    setTrayOrder(shuffledPieceIds())
    setSelectedPiece(null)
    selectedRef.current = null
    setShowPreview(false)
    setNow(Date.now())
    toast.success('Puzzle restarted — pieces reshuffled.')
  }

  if (!ready || !monument) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <span className="spinner spinner--lg" aria-label="Loading jigsaw…" />
      </div>
    )
  }

  const accentColor = monument.accent === 'green' ? '#168447' : '#46a9d8'
  const placedSet = new Set(stats.placedIds)
  const placedCount = stats.placedIds.length
  const elapsedSeconds = completedInfo
    ? completedInfo.completionSeconds
    : startedAt ? Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000)) : 0
  const liveScore = calculateJigsawScore(stats.mistakes, stats.hints, stats.rotationsUsed ?? 0)
  const rotationsUsed = stats.rotationsUsed ?? 0
  const trayPieces = trayOrder.filter((id) => !placedSet.has(id))
  const boardAspect = clampBoardAspect(naturalAspect)
  const pieceAspect = (JIGSAW_ROWS * boardAspect) / JIGSAW_COLS

  const sliceFor = (pieceId: number) => pieceSliceStyle({
    image: monument.image,
    pieceId,
    cols: JIGSAW_COLS,
    rows: JIGSAW_ROWS,
    imageAspect: naturalAspect,
    boardAspect,
    imagePosition: monument.imagePosition,
  })

  const sliceRotatedFor = (pieceId: number) => rotatedPieceSliceStyle({
    image: monument.image,
    pieceId,
    cols: JIGSAW_COLS,
    rows: JIGSAW_ROWS,
    imageAspect: naturalAspect,
    boardAspect,
    imagePosition: monument.imagePosition,
    rotation: stats.rotations?.[pieceId] ?? 0,
  })

  return (
    <main className="jigsaw-page">
      {showVoterCardModal && (
        <div className="confirm-overlay" role="dialog" aria-modal="true" aria-label="Voter card collection">
          <div className="confirm-box" style={{ maxWidth: '450px' }}>
            <h3 style={{ marginBottom: '8px' }}>Your Voter&apos;s Card Number</h3>
            <p style={{ color: 'var(--ink-light)', marginBottom: '4px', fontSize: '14px' }}>
              Enter your 19-character VIN printed on your Permanent Voter Card (PVC).
            </p>
            <p style={{ color: 'var(--muted)', marginBottom: '20px', fontSize: '12px' }}>
              Find it below your photo on the front of your PVC card.
            </p>
            <input
              type="text"
              value={votersCardNumber}
              onChange={(e) => setVotersCardNumber(e.target.value.toUpperCase().replace(/\s/g, '').slice(0, 19))}
              placeholder="e.g. 90F5B4C39A987654321"
              style={{ width: '100%', padding: '12px', borderRadius: '8px', border: votersCardNumber.length > 0 && votersCardNumber.length !== 19 ? '2px solid #ef4444' : votersCardNumber.length === 19 ? '2px solid #168447' : '2px solid var(--line)', fontSize: '15px', marginBottom: '6px', fontFamily: 'monospace', letterSpacing: '0.08em', outline: 'none' }}
              autoFocus
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '20px' }}>
              <span style={{ fontSize: '12px', color: votersCardNumber.length === 19 ? '#168447' : votersCardNumber.length > 0 ? '#ef4444' : 'var(--muted)' }}>
                {votersCardNumber.length}/19 characters{votersCardNumber.length === 19 && ' ✓'}
              </span>
              {votersCardNumber.length > 0 && !/^[A-Z0-9]+$/.test(votersCardNumber) && (
                <span style={{ fontSize: '12px', color: '#ef4444' }}>Letters and numbers only</span>
              )}
            </div>
            <div className="confirm-actions">
              <button
                className="button button-dark"
                onClick={() => { setShowVoterCardModal(false); void submitScore(votersCardNumber) }}
                disabled={votersCardNumber.length !== 19 || !/^[A-Z0-9]{19}$/.test(votersCardNumber) || submitting}
                style={{ opacity: votersCardNumber.length === 19 && /^[A-Z0-9]{19}$/.test(votersCardNumber) ? 1 : 0.5 }}
              >
                {submitting ? 'Submitting…' : 'Submit Challenge'}
              </button>
              <button className="button" style={{ background: 'var(--soft)', color: 'var(--ink)' }} onClick={() => setShowVoterCardModal(false)} disabled={submitting}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <SiteHeader
        className="detail-header quiz-header"
        left={<span className="quiz-header-label" style={{ color: accentColor }}>{monument.name} · Jigsaw</span>}
        right={<span className="quiz-header-progress">{placedCount}/{JIGSAW_PIECES} pieces placed</span>}
      />

      <div className="jigsaw-body">
        <div className="jigsaw-stats" aria-label="Puzzle status">
          <span className="jigsaw-stat"><Puzzle size={15} style={{ color: accentColor }} /> {placedCount}/{JIGSAW_PIECES} placed</span>
          <span className="jigsaw-stat"><Clock size={15} style={{ color: accentColor }} /> {formatClock(elapsedSeconds)}</span>
          <span className="jigsaw-stat"><AlertTriangle size={15} style={{ color: '#d92e35' }} /> {stats.mistakes} mistakes</span>
          <span className="jigsaw-stat"><Eye size={15} style={{ color: accentColor }} /> {stats.hints} peeks</span>
          <span className="jigsaw-stat"><Trophy size={15} style={{ color: accentColor }} /> {completedInfo ? completedInfo.score : liveScore} pts</span>
        </div>
        <div className="jigsaw-progress" role="progressbar" aria-valuenow={placedCount} aria-valuemax={JIGSAW_PIECES} aria-label="Puzzle progress">
          <div className="jigsaw-progress-fill" style={{ width: `${(placedCount / JIGSAW_PIECES) * 100}%`, background: accentColor }} />
        </div>

        <div className="jigsaw-layout">
          <div>
            <div
              ref={boardRef}
              className="jigsaw-board"
              style={{
                gridTemplateColumns: `repeat(${JIGSAW_COLS}, 1fr)`,
                gridTemplateRows: `repeat(${JIGSAW_ROWS}, 1fr)`,
                aspectRatio: `${boardAspect} / 1`,
                width: `min(100%, calc(54vh * ${boardAspect}), 430px)`,
              }}
              aria-label={`Jigsaw board — portrait of ${monument.subject}`}
            >
              {Array.from({ length: JIGSAW_PIECES }, (_, slot) => {
                const filled = placedSet.has(slot)
                if (filled) {
                  return (
                    <div key={slot} className="jigsaw-slot jigsaw-slot--placed" style={{ aspectRatio: 'auto' }}>
                      <div className="jigsaw-piece-fill" style={sliceFor(slot)} />
                    </div>
                  )
                }
                return (
                  <button
                    key={slot}
                    type="button"
                    className={`jigsaw-slot jigsaw-slot--empty${wrongSlot === slot ? ' jigsaw-slot--wrong' : ''}`}
                    onClick={() => handleSlotTap(slot)}
                    aria-label={`Board slot ${slot + 1}`}
                  />
                )
              })}
            </div>

            <div className="jigsaw-tray-wrap">
            <p className="jigsaw-tray-title">Your pieces ({trayPieces.length} left) — drag onto the board, or tap a piece then a slot. Double-tap a piece to rotate it.</p>
            <div className="jigsaw-tray" aria-label="Puzzle pieces tray">
              {trayPieces.map((pieceId) => {
                const deg = (stats.rotations?.[pieceId] ?? 0) as PieceRotation
                return (
                  <button
                    key={pieceId}
                    type="button"
                    className={`jigsaw-piece${selectedPiece === pieceId ? ' jigsaw-piece--selected' : ''}${dragSrcId === pieceId ? ' jigsaw-piece--dragging-src' : ''}${wrongPiece === pieceId ? ' jigsaw-piece--wrong' : ''}${deg !== 0 ? ' jigsaw-piece--rotated' : ''}`}
                    style={{ aspectRatio: `${pieceAspect} / 1` }}
                    aria-label={`Puzzle piece ${pieceId + 1}${deg !== 0 ? `, rotated ${deg} degrees` : ''}`}
                    aria-pressed={selectedPiece === pieceId}
                    onPointerDown={(e) => onPiecePointerDown(e, pieceId)}
                    onClick={(e) => { if (e.detail === 0) toggleSelect(pieceId) }}
                    onDoubleClick={() => rotatePiece(pieceId)}
                  >
                    <span
                      className="jigsaw-piece-fill"
                      style={sliceRotatedFor(pieceId)}
                      aria-hidden="true"
                    />
                  </button>
                )
              })}
              {trayPieces.length === 0 && (
                <p className="jigsaw-help" style={{ gridColumn: '1 / -1' }}>Every piece is in place. Beautiful.</p>
              )}
            </div>
            </div>
          </div>

          <aside className="jigsaw-side">
            <div className="jigsaw-preview">
              <p className="jigsaw-preview-label">Full portrait</p>
              {showPreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={monument.image} alt={`Completed portrait of ${monument.subject}`} style={{ objectFit: monument.portraitFit ?? 'cover', objectPosition: monument.imagePosition ?? 'top center' }} />
              ) : (
                <div className="jigsaw-preview-hidden"><span>Peek to reveal the finished portrait.<br />Each peek costs {JIGSAW_HINT_PENALTY} pts.</span></div>
              )}
            </div>
            <div className="jigsaw-actions">
              <button
                type="button"
                className="button"
                style={{ background: 'var(--soft)', color: 'var(--ink)' }}
                onClick={() => { if (selectedPiece != null) rotatePiece(selectedPiece) }}
                disabled={!!completedInfo || selectedPiece == null}
                title={selectedPiece == null ? 'Tap a piece first, then rotate it' : 'Rotate selected piece 90°'}
              >
                <RotateCw size={16} /> Rotate piece{rotationsUsed > 0 ? ` (${rotationsUsed} rotated)` : ''}
              </button>
              <button type="button" className="button" style={{ background: 'var(--soft)', color: 'var(--ink)' }} onClick={togglePreview} disabled={!!completedInfo}>
                {showPreview ? <><EyeOff size={16} /> Hide portrait</> : <><Eye size={16} /> Peek at portrait (−{JIGSAW_HINT_PENALTY} pts)</>}
              </button>
              <button type="button" className="button" style={{ background: 'var(--soft)', color: 'var(--ink)' }} onClick={handleRestart} disabled={!!completedInfo}>
                <RotateCcw size={16} /> Restart &amp; reshuffle
              </button>
            </div>
            <p className="jigsaw-help">
              Pieces arrive rotated, like they&apos;ve been tipped out of a box. Double-tap a piece (or select it and press
              Rotate) to turn it upright — a piece only snaps in when it is upright <em>and</em> in its true slot.
              Wrong drops cost {JIGSAW_MISTAKE_PENALTY} pts, rotating a piece costs {JIGSAW_ROTATE_PENALTY} pt.
              Study each piece against the portrait of {monument.subject} before placing it.
            </p>
            <Link href={`/challenge/${monument.slug}/instructions`} className="text-link" style={{ alignSelf: 'flex-start' }}>
              <ArrowLeft size={15} /> Back to challenge
            </Link>
          </aside>
        </div>

        {completedInfo && (
          <div className="jigsaw-complete" style={{ borderColor: accentColor }}>
            <Trophy size={30} style={{ color: accentColor, marginBottom: 8 }} />
            <h2>Puzzle complete!</h2>
            <p>
              You rebuilt the portrait of {monument.subject} in {formatClock(completedInfo.completionSeconds)} with {stats.mistakes} mistake{stats.mistakes === 1 ? '' : 's'}, {stats.hints} peek{stats.hints === 1 ? '' : 's'} and {rotationsUsed} rotation{rotationsUsed === 1 ? '' : 's'}.
              <br />
              100 − {stats.mistakes}×{JIGSAW_MISTAKE_PENALTY} − {stats.hints}×{JIGSAW_HINT_PENALTY} − {rotationsUsed}×{JIGSAW_ROTATE_PENALTY} = <strong style={{ color: accentColor }}>{completedInfo.score} pts</strong>
            </p>
            <div className="jigsaw-complete-stats">
              <span className="jigsaw-stat"><CheckCircle2 size={15} style={{ color: accentColor }} /> {JIGSAW_PIECES}/{JIGSAW_PIECES} pieces</span>
              <span className="jigsaw-stat"><Clock size={15} style={{ color: accentColor }} /> {formatClock(completedInfo.completionSeconds)}</span>
              <span className="jigsaw-stat"><Trophy size={15} style={{ color: accentColor }} /> {completedInfo.score}/100 pts</span>
            </div>
            <button type="button" className="button button-primary" onClick={handleClaim} disabled={submitting} style={{ background: accentColor }}>
              {submitting ? 'Submitting…' : <>Claim {completedInfo.score} points <ArrowRight size={16} /></>}
            </button>
          </div>
        )}
      </div>

      {dragPos && (
        <div
          className="jigsaw-drag-clone"
          style={{
            left: dragPos.x, top: dragPos.y, width: dragPos.width, height: dragPos.height,
            ...(stats.rotations?.[dragPos.pieceId]
              ? rotatedPieceSliceStyle({
                  image: monument.image,
                  pieceId: dragPos.pieceId,
                  cols: JIGSAW_COLS,
                  rows: JIGSAW_ROWS,
                  imageAspect: naturalAspect,
                  boardAspect,
                  imagePosition: monument.imagePosition,
                  rotation: stats.rotations[dragPos.pieceId],
                })
              : sliceFor(dragPos.pieceId)),
          }}
          aria-hidden="true"
        />
      )}
    </main>
  )
}
