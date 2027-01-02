'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowRight, Lock, CheckCircle2, HelpCircle, Trophy, Puzzle, ListChecks, MousePointerClick, RotateCcw } from 'lucide-react'
import { getMonument } from '@/lib/data/index'
import type { Monument } from '@/lib/data/index'
import { getExploredHotspots, getBestAttempt, getAttemptCount, getCumulativeScore, getLastPlayedGameType, getAttemptGameType, type QuizAttempt, type GameType } from '@/lib/storage'
import { getClientSession } from '@/lib/session-client'
import { MAX_ATTEMPTS, MAX_SCORE_PER_ATTEMPT } from '@/lib/quiz'
import { JIGSAW_PIECES } from '@/lib/jigsaw'
import SiteHeader from '@/components/SiteHeader'

export default function InstructionsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = React.use(params)
  const router = useRouter()
  const [monument, setMonument] = useState<Monument | null>(null)
  const [exploredCount, setExploredCount] = useState(0)
  const [ready, setReady] = useState(false)
  const [locked, setLocked] = useState(true)
  const [bestAttempt, setBestAttempt] = useState<QuizAttempt | null>(null)
  const [attemptCount, setAttemptCount] = useState(0)
  const [cumulativeScore, setCumulativeScore] = useState(0)
  // Game choice: on a retake the previously played game is pre-selected
  // (null for first-timers, who pick explicitly), but can be switched.
  const [lastGame, setLastGame] = useState<GameType | null>(null)
  const [selectedGame, setSelectedGame] = useState<GameType | null>(null)

  useEffect(() => {
    const m = getMonument(slug)
    if (!m) { router.replace('/monuments'); return }

    const player = getClientSession()
    if (player && player.userRole !== 'participant') {
      router.replace(`/monuments/${slug}/explore`)
      return
    }

    const explored = getExploredHotspots(slug)
    const best = getBestAttempt(slug)
    const count = getAttemptCount(slug)
    const cumulative = getCumulativeScore(slug)
    setMonument(m)
    setExploredCount(explored.length)
    setLocked(explored.length < m.hotspots.length)
    setBestAttempt(best)
    setAttemptCount(count)
    setCumulativeScore(cumulative)
    const last = getLastPlayedGameType(slug)
    setLastGame(last)
    setSelectedGame(last)
    setReady(true)
  }, [slug, router])

  if (!ready || !monument) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <span className="spinner spinner--lg" aria-label="Loading…" />
      </div>
    )
  }

  const accentColor = monument.accent === 'green' ? '#168447' : '#46a9d8'
  const accentSoft = monument.accent === 'green' ? '#eaf2ee' : '#e7f2f8'
  const total = monument.hotspots.length

  return (
    <main className="challenge-page">
      <SiteHeader
        className="detail-header"
        left={<Link href={`/monuments/${monument.slug}/explore`} className="text-link"><ArrowLeft size={16} /> Back to monument</Link>}
        right={<Link href={`/leaderboard/${monument.slug}`} className="text-link" style={{ fontSize: 12 }}>Leaderboard <ArrowRight size={14} /></Link>}
      />

      <div className="instructions-body">
        <div className="instructions-inner">
          <h1 className="instructions-title">{monument.name}</h1>

          {/* Returning player — cumulative score banner */}
          {bestAttempt && (
            <div className="instructions-returning-banner" style={{ borderColor: accentColor, background: accentSoft }}>
              <Trophy size={18} style={{ color: accentColor, flexShrink: 0 }} />
              <div style={{ flex: 1 }}>
                <p className="status-label">Best attempt: <strong style={{ color: accentColor }}>{bestAttempt.score} / {MAX_SCORE_PER_ATTEMPT} pts</strong></p>
                <p className="status-desc">{getAttemptGameType(bestAttempt) === 'jigsaw'
                  ? `Jigsaw completed · ${bestAttempt.jigsaw?.pieces ?? JIGSAW_PIECES} pieces · ${attemptCount} of ${MAX_ATTEMPTS} attempts used`
                  : `${bestAttempt.correctCount}/10 correct · ${attemptCount} of ${MAX_ATTEMPTS} attempts used`}</p>
                {attemptCount > 0 && (
                  <div style={{ marginTop: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--muted)', marginBottom: 3 }}>
                      <span>Cumulative: {cumulativeScore} / 1,000 pts</span>
                    </div>
                    <div style={{ height: 4, borderRadius: 2, background: 'var(--line)' }}>
                      <div style={{ height: '100%', borderRadius: 2, background: accentColor, width: `${(cumulativeScore / 1000) * 100}%` }} />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="instructions-status" style={{ borderColor: locked ? 'var(--line)' : accentColor, background: locked ? 'var(--soft)' : accentSoft }}>
            
            <div className="status-row">
              {locked
                ? <Lock size={20} style={{ color: 'var(--muted)', flexShrink: 0 }} />
                : <CheckCircle2 size={20} style={{ color: accentColor, flexShrink: 0 }} />}
              <div>
                <p className="status-label">{locked ? 'Challenge locked' : bestAttempt ? 'Ready to retake' : 'Ready to begin'}</p>
                {locked && <p className="status-desc">{exploredCount} of {total} chapters explored</p>}
              </div>
            </div>

            {locked && (
              <div className="status-progress-bar">
                <div className="status-progress-fill" style={{ width: `${(exploredCount / total) * 100}%`, background: accentColor }} />
              </div>
            )}
          </div>

          {/* Game choice — available once every chapter is explored */}
          {!locked && (
            <div className="game-choice">
              <h2 className="game-choice-title">Choose your game</h2>
              <p className="game-choice-hint">
                {lastGame
                  ? <>Last time you played the <strong>{lastGame === 'jigsaw' ? 'Jigsaw' : 'Option Quiz'}</strong> — retake it below, or switch to the other game.</>
                  : <>You&apos;ve finished every chapter. Pick how you want to prove it — both games score up to {MAX_SCORE_PER_ATTEMPT} pts per attempt and share your {MAX_ATTEMPTS} attempts.</>}
              </p>
              <div className="game-choice-grid" role="radiogroup" aria-label="Choose a game">
                {([
                  {
                    type: 'quiz' as GameType,
                    name: 'Option Quiz',
                    desc: 'Ten questions from the chapters you explored. Pick the right answer for each — fresh questions on every retake.',
                    meta: `10 questions · ${MAX_SCORE_PER_ATTEMPT} pts`,
                    icon: <ListChecks size={20} style={{ color: accentColor }} />,
                    media: null,
                  },
                  {
                    type: 'jigsaw' as GameType,
                    name: 'Jigsaw Puzzle',
                    desc: `Rebuild the portrait of ${monument.subject} from ${JIGSAW_PIECES} shuffled, rotated pieces. About a 10-minute sit-down — wrong drops, rotations and peeks all cost points.`,
                    meta: `${JIGSAW_PIECES} pieces · ${MAX_SCORE_PER_ATTEMPT} pts`,
                    icon: <Puzzle size={20} style={{ color: accentColor }} />,
                    media: monument.image,
                  },
                ]).map((game) => {
                  const selected = selectedGame === game.type
                  return (
                    <button
                      key={game.type}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setSelectedGame(game.type)}
                      className={`game-choice-card${selected ? ' game-choice-card--selected' : ''}`}
                      style={selected ? { borderColor: accentColor, color: accentColor } : {}}
                    >
                      {selected && <span className="game-choice-check"><CheckCircle2 size={16} style={{ color: accentColor }} /></span>}
                      <span className="game-choice-media">
                        {game.media
                          ? <img src={game.media} alt={`Portrait of ${monument.subject} — jigsaw picture`} />
                          : game.icon}
                      </span>
                      <span className="game-choice-body" style={{ display: 'block' }}>
                        {lastGame === game.type && <span className="game-choice-last">You played this last time</span>}
                        <span className="game-choice-name">{game.icon}{game.name}</span>
                        <span className="game-choice-desc" style={{ display: 'block' }}>{game.desc}</span>
                        <span className="game-choice-meta">{game.meta}</span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div className="instructions-rules">
            <div className="rules-grid">
              {(selectedGame === 'jigsaw' ? [
                { icon: <Puzzle size={22} style={{ color: accentColor }} />, title: `${JIGSAW_PIECES} puzzle pieces` },
                { icon: <MousePointerClick size={22} style={{ color: accentColor }} />, title: 'Drag, tap & double-tap to rotate' },
                { icon: <CheckCircle2 size={22} style={{ color: accentColor }} />, title: `${MAX_SCORE_PER_ATTEMPT} pts per attempt` },
                { icon: <RotateCcw size={22} style={{ color: accentColor }} />, title: `${MAX_ATTEMPTS} retakes max` },
              ] : [
                { icon: <HelpCircle size={22} style={{ color: accentColor }} />, title: '10 questions' },
                { icon: <Trophy size={22} style={{ color: accentColor }} />, title: '10 pts each' },
                { icon: <CheckCircle2 size={22} style={{ color: accentColor }} />, title: `${MAX_SCORE_PER_ATTEMPT} pts per attempt` },
                { icon: <Trophy size={22} style={{ color: accentColor }} />, title: `${MAX_ATTEMPTS} retakes max` },
              ]).map((rule) => (
                <div className="rule-card" key={rule.title}>
                  {rule.icon}
                  <h3>{rule.title}</h3>
                </div>
              ))}
            </div>
            <p style={{ marginTop: 10, fontSize: 12, color: 'var(--muted)', textAlign: 'center' }}>
              {selectedGame === 'jigsaw'
                ? `Scores accumulate across retakes — max 1,000 pts total. Pieces arrive rotated: a wrong drop costs 2 pts, rotating a piece 1 pt, peeking at the portrait 5 pts. Most people need about 10 minutes.`
                : 'Scores accumulate across retakes — max 1,000 pts total. Each retake shows fresh questions.'}
            </p>
          </div>

          <div className="instructions-cta">
            {locked ? (
              <Link href={`/monuments/${monument.slug}/explore`} className="button button-dark">
                Continue exploring <ArrowRight size={16} />
              </Link>
            ) : attemptCount >= MAX_ATTEMPTS ? (
              <div style={{ textAlign: 'center' }}>
                <p style={{ fontSize: 14, color: 'var(--muted)', marginBottom: 8 }}>All 10 attempts used. Final score: <strong style={{ color: accentColor }}>{cumulativeScore} / 1,000</strong></p>
                <Link href={`/leaderboard/${monument.slug}`} className="button button-primary">
                  View leaderboard <ArrowRight size={16} />
                </Link>
              </div>
            ) : !selectedGame ? (
              <button type="button" className="button button-primary" disabled>
                Choose a game above to begin
              </button>
            ) : (
              <Link href={`/challenge/${monument.slug}/${selectedGame === 'jigsaw' ? 'jigsaw' : 'quiz'}`} className="button button-primary">
                {bestAttempt
                  ? <>Retake the {selectedGame === 'jigsaw' ? 'jigsaw' : 'quiz'} ({MAX_ATTEMPTS - attemptCount} left) <ArrowRight size={16} /></>
                  : <>Start the {selectedGame === 'jigsaw' ? 'jigsaw' : 'challenge'} <ArrowRight size={16} /></>}
              </Link>
            )}
            <Link href={`/leaderboard/${monument.slug}`} className="text-link">
              Leaderboard <ArrowRight size={15} />
            </Link>
          </div>

        </div>
      </div>
    </main>
  )
}
