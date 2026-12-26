'use client'

import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, ArrowRight, AlertTriangle, CheckCircle2 } from 'lucide-react'
import { toast } from 'sonner'
import { getMonument } from '@/lib/data/index'
import type { Monument, Question } from '@/lib/data/index'
import {
  getActiveAttempt,
  saveAttempt,
  addToHistory,
  clearActiveAttempt,
  generateId,
  getUsedQuestionIds,
  getAttemptCount,
  getAttemptHistory,
  getAttemptGameType,
  type QuizAttempt,
} from '@/lib/storage'
import { getClientSession } from '@/lib/session-client'
import { selectQuestions, calculateScore, MAX_ATTEMPTS } from '@/lib/quiz'
import SiteHeader from '@/components/SiteHeader'

export default function QuizPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = React.use(params)
  const router = useRouter()
  const [monument, setMonument] = useState<Monument | null>(null)
  const [attempt, setAttempt] = useState<QuizAttempt | null>(null)
  const [questions, setQuestions] = useState<Question[]>([])
  const [currentIdx, setCurrentIdx] = useState(0)
  const [answers, setAnswers] = useState<Record<string, number>>({})
  const [selectedNow, setSelectedNow] = useState<number | null>(null)
  const [showConfirm, setShowConfirm] = useState(false)
  const [showVoterCardModal, setShowVoterCardModal] = useState(false)
  const [votersCardNumber, setVotersCardNumber] = useState('')
  const [userRole, setUserRole] = useState<'participant' | 'organizer' | 'admin'>('participant')
  const [ready, setReady] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  // Monuments that don't require a voter's card number
  const requiresVoterCard = !['oyebanji', 'ekiti-logo'].includes(slug)

  useEffect(() => {
    const player = getClientSession()
    if (!player) { router.replace(`/signin?redirect=/challenge/${slug}/quiz`); return }

    // Organizers set up monuments and admins oversee the platform —
    // neither takes the quiz (their scores would pollute the leaderboard).
    if (player.userRole !== 'participant') {
      router.replace(`/monuments/${slug}/explore`)
      return
    }

    const m = getMonument(slug)
    if (!m) { router.replace('/monuments'); return }

    const existing = getActiveAttempt(slug)
    // If a completed attempt exists in storage (returning player who didn't use the replay button),
    // save it to history and clear it so a fresh attempt can begin.
    if (existing?.status === 'completed') {
      if (!getAttemptHistory(slug).some((a) => a.id === existing.id)) {
        addToHistory(existing)
      }
      clearActiveAttempt(slug)
    }

    setUserRole(player.userRole)

    // Only resume an in-progress attempt if it is a quiz attempt — an abandoned
    // jigsaw attempt is discarded when the player switches games.
    if (existing?.status === 'in_progress' && getAttemptGameType(existing) !== 'quiz') {
      clearActiveAttempt(slug)
    }
    let currentAttempt = existing?.status === 'in_progress' && getAttemptGameType(existing) === 'quiz' ? existing : null
    let qs: Question[]

    if (currentAttempt && currentAttempt.status === 'in_progress') {
      const qMap = Object.fromEntries(m.questions.map((q) => [q.id, q]))
      qs = currentAttempt.assignedQuestionIds.map((id) => qMap[id]).filter(Boolean)
      setAnswers(currentAttempt.answers)
    } else {
      const usedIds = getUsedQuestionIds(slug)
      const attemptNumber = getAttemptCount(slug) + 1
      qs = selectQuestions(m.questions, 10, usedIds)
      currentAttempt = {
        id: generateId(),
        monumentSlug: slug,
        playerId: player.id,
        assignedQuestionIds: qs.map((q) => q.id),
        answers: {},
        startedAt: new Date().toISOString(),
        submittedAt: null,
        score: 0,
        correctCount: 0,
        status: 'in_progress',
        attemptNumber,
      }
      saveAttempt(currentAttempt)
    }

    setMonument(m)
    setAttempt(currentAttempt)
    setQuestions(qs)
    setReady(true)
  }, [slug, router])

  function selectAnswer(qId: string, idx: number) {
    if (!attempt) return
    setSelectedNow(idx)
    const newAnswers = { ...answers, [qId]: idx }
    setAnswers(newAnswers)
    const updated = { ...attempt, answers: newAnswers }
    setAttempt(updated)
    saveAttempt(updated)
  }

  function handleNext() { setSelectedNow(null); setCurrentIdx((i) => i + 1) }
  function handlePrev() { setSelectedNow(null); setCurrentIdx((i) => i - 1) }

  function handleSubmit() {
    if (!attempt || !monument) return
    const unanswered = questions.filter((q) => answers[q.id] === undefined).length
    if (unanswered > 0) { setShowConfirm(true); return }
    
    // Check retake limit
    const attemptsDone = getAttemptCount(slug)
    if (attemptsDone >= MAX_ATTEMPTS) {
      toast.error('You have reached the maximum of 10 attempts for this challenge.')
      return
    }

    // For participants, prompt for the voter card only if none is on file
    // for this monument yet — retakes reuse the previously submitted VIN.
    void promptVoterCardOrSubmit()
  }

  async function hasVoterCardOnFile(): Promise<boolean> {
    try {
      const res = await fetch(`/api/leaderboard/status?slug=${slug}`, { cache: 'no-store' })
      if (!res.ok) return false
      const data = await res.json()
      return Boolean(data.hasVoterCard)
    } catch {
      return false
    }
  }

  async function promptVoterCardOrSubmit() {
    if (userRole === 'participant' && requiresVoterCard) {
      if (await hasVoterCardOnFile()) {
        finalSubmit()
      } else {
        setShowVoterCardModal(true)
      }
    } else {
      finalSubmit()
    }
  }

  function finalSubmit() {
    if (!attempt || !monument) return
    const player = getClientSession()
    if (!player) return

    setSubmitting(true)

    const { score, correctCount } = calculateScore(questions, answers)
    const now = new Date()
    const completionSeconds = Math.round((now.getTime() - new Date(attempt.startedAt).getTime()) / 1000)

    const completed: QuizAttempt = {
      ...attempt,
      gameType: 'quiz',
      answers,
      submittedAt: now.toISOString(),
      score,
      correctCount,
      status: 'completed',
    }

    saveAttempt(completed)
    addToHistory(completed)

    fetch('/api/leaderboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        monumentSlug: monument.slug,
        gameType: 'quiz',
        score,           // per-attempt score (max 100); server accumulates cumulative
        correctCount,
        completionSeconds,
        votersCardNumber: userRole === 'participant' ? votersCardNumber : undefined
      }),
    }).then(async (r) => {
      if (r.ok) {
        // Broadcast leaderboard update via WebSocket
        const { getWebSocketClient } = await import('@/lib/websocket')
        const ws = getWebSocketClient(player.id, player.displayName)
        if (!ws.isConnected()) await ws.connect().catch(() => {})
        ws.sendLeaderboardUpdate(monument.slug, {
          displayName: player.displayName,
          score,
          correctCount,
        })
        ws.sendQuizSubmission(monument.slug, score, correctCount)
      }
    }).catch(() => {
      toast.error('Score saved locally, but failed to post to leaderboard.')
    })

    router.push(`/challenge/${monument.slug}/results`)
  }

  if (!ready || !monument || !attempt || questions.length === 0) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <span className="spinner spinner--lg" aria-label="Loading challenge…" />
      </div>
    )
  }

  const accentColor = monument.accent === 'green' ? '#168447' : '#46a9d8'
  const question = questions[currentIdx]
  const savedAnswer = answers[question.id] ?? null
  const displayAnswer = selectedNow !== null ? selectedNow : savedAnswer
  const answeredCount = questions.filter((q) => answers[q.id] !== undefined).length
  const isLast = currentIdx === questions.length - 1

  return (
    <main className="quiz-page">
      {showConfirm && (
        <div className="confirm-overlay" role="dialog" aria-modal="true" aria-label="Submit confirmation">
          <div className="confirm-box">
            <AlertTriangle size={28} style={{ color: '#d92e35', marginBottom: 12 }} />
            <h3>Submit with unanswered questions?</h3>
            <p>You have {questions.filter((q) => answers[q.id] === undefined).length} unanswered question(s). Unanswered questions score 0 points.</p>
            <div className="confirm-actions">
              <button className="button button-dark" onClick={() => { setShowConfirm(false); void promptVoterCardOrSubmit() }}>Submit anyway</button>
              <button className="button" style={{ background: 'var(--soft)', color: 'var(--ink)' }} onClick={() => setShowConfirm(false)}>Go back</button>
            </div>
          </div>
        </div>
      )}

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
              style={{
                width: '100%',
                padding: '12px',
                borderRadius: '8px',
                border: votersCardNumber.length > 0 && votersCardNumber.length !== 19
                  ? '2px solid #ef4444'
                  : votersCardNumber.length === 19
                    ? '2px solid #168447'
                    : '2px solid var(--line)',
                fontSize: '15px',
                marginBottom: '6px',
                fontFamily: 'monospace',
                letterSpacing: '0.08em',
                outline: 'none',
              }}
              autoFocus
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '20px' }}>
              <span style={{ fontSize: '12px', color: votersCardNumber.length === 19 ? '#168447' : votersCardNumber.length > 0 ? '#ef4444' : 'var(--muted)' }}>
                {votersCardNumber.length}/19 characters
                {votersCardNumber.length === 19 && ' ✓'}
              </span>
              {votersCardNumber.length > 0 && !/^[A-Z0-9]+$/.test(votersCardNumber) && (
                <span style={{ fontSize: '12px', color: '#ef4444' }}>Letters and numbers only</span>
              )}
            </div>
            <div className="confirm-actions">
              <button 
                className="button button-dark" 
                onClick={() => { setShowVoterCardModal(false); finalSubmit() }}
                disabled={votersCardNumber.length !== 19 || !/^[A-Z0-9]{19}$/.test(votersCardNumber) || submitting}
                style={{ opacity: votersCardNumber.length === 19 && /^[A-Z0-9]{19}$/.test(votersCardNumber) ? 1 : 0.5 }}
              >
                {submitting ? 'Submitting…' : 'Submit Challenge'}
              </button>
              <button 
                className="button" 
                style={{ background: 'var(--soft)', color: 'var(--ink)' }} 
                onClick={() => setShowVoterCardModal(false)}
                disabled={submitting}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <SiteHeader
        className="detail-header quiz-header"
        left={<span className="quiz-header-label" style={{ color: accentColor }}>{monument.name}</span>}
        right={<span className="quiz-header-progress">{answeredCount}/{questions.length} answered</span>}
      />

      <div className="quiz-body">
        <div className="quiz-progress-wrap">
          <div className="quiz-progress-bar">
            <div className="quiz-progress-fill" style={{ width: `${((currentIdx + 1) / questions.length) * 100}%`, background: accentColor }} />
          </div>
          <span className="quiz-progress-text">Question {currentIdx + 1} of {questions.length}</span>
        </div>

        <div className="question-card">
          <p className="question-number" style={{ color: accentColor }}>Question {currentIdx + 1}</p>
          <h2 className="question-text">{question.questionText}</h2>
          <div className="options-list" role="group" aria-label="Answer options">
            {question.options.map((option, optIdx) => {
              const isSelected = displayAnswer === optIdx
              return (
                <button
                  key={optIdx}
                  className={`option-btn${isSelected ? ' option-selected' : ''}`}
                  style={isSelected ? { borderColor: accentColor, background: monument.accent === 'green' ? '#eaf2ee' : '#e7f2f8' } : {}}
                  onClick={() => selectAnswer(question.id, optIdx)}
                  aria-pressed={isSelected}
                >
                  <span className="option-letter" style={isSelected ? { background: accentColor, color: '#fff' } : { borderColor: accentColor, color: accentColor }}>
                    {String.fromCharCode(65 + optIdx)}
                  </span>
                  <span className="option-text">{option}</span>
                  {isSelected && <CheckCircle2 size={16} style={{ color: accentColor, flexShrink: 0 }} aria-hidden="true" />}
                </button>
              )
            })}
          </div>
        </div>

        <div className="question-dots" aria-label="Question progress">
          {questions.map((q, i) => (
            <button
              key={q.id}
              className="question-dot"
              style={{
                background: i === currentIdx ? accentColor : answers[q.id] !== undefined ? accentColor + '55' : 'var(--line)',
                transform: i === currentIdx ? 'scale(1.3)' : 'none',
              }}
              onClick={() => { setSelectedNow(null); setCurrentIdx(i) }}
              aria-label={`Question ${i + 1}${answers[q.id] !== undefined ? ' (answered)' : ''}`}
              aria-current={i === currentIdx ? 'true' : undefined}
            />
          ))}
        </div>

        <div className="quiz-nav">
          <button className="button quiz-nav-prev" style={{ background: 'var(--soft)', color: 'var(--ink)' }} onClick={handlePrev} disabled={currentIdx === 0}>
            <ArrowLeft size={16} /> Previous
          </button>
          {isLast ? (
            <button
              className="button quiz-nav-submit"
              style={{ background: accentColor, color: '#fff' }}
              onClick={handleSubmit}
              disabled={submitting}
            >
              {submitting
                ? <><span className="spinner spinner--sm spinner--white" aria-hidden /> Submitting…</>
                : <>Submit challenge <ArrowRight size={16} /></>}
            </button>
          ) : (
            <button
              className="button quiz-nav-next"
              style={{ background: accentColor, color: '#fff' }}
              onClick={handleNext}
            >
              Next question <ArrowRight size={16} />
            </button>
          )}
        </div>
      </div>
    </main>
  )
}
