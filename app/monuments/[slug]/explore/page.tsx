'use client'

import React, { useState, useEffect, useMemo, useRef } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Lock,
  QrCode,
  RefreshCw,
  X,
} from 'lucide-react'
import { getMonument } from '@/lib/data/index'
import type { Monument, Hotspot, Story } from '@/lib/data/index'
import { getExploredHotspots, markHotspotExplored } from '@/lib/storage'
import { getClientSession } from '@/lib/session-client'
import { getWebSocketClient } from '@/lib/websocket'
import SiteHeader from '@/components/SiteHeader'
import HotspotQRCode from '@/components/HotspotQRCode'

// ── Helpers ────────────────────────────────────────────────────────────────

function readableOn(hex: string): string {
  const h = hex.replace('#', '')
  const lin = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  })
  const L = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
  const darkL = 0.009
  return 1.05 / (L + 0.05) >= (L + 0.05) / (darkL + 0.05) ? '#ffffff' : '#0f1a20'
}

function scopeStyle(accent: string): React.CSSProperties {
  return { '--xp-accent': accent, '--xp-on': readableOn(accent) } as React.CSSProperties
}

type Connection = 'connecting' | 'live' | 'offline'

// ── Styles ─────────────────────────────────────────────────────────────────

const STYLES = `
.xp-scope{--xp-line:color-mix(in srgb,currentColor 14%,transparent);--xp-tint:color-mix(in srgb,var(--xp-accent) 8%,transparent)}
.xp-progress{display:flex;gap:4px;margin-top:20px}
.xp-seg{flex:1;height:6px;border-radius:3px;background:var(--xp-line);transition:background .4s ease}
.xp-seg.on{background:var(--xp-accent)}
.xp-count{margin:8px 0 0;font-size:13px;color:var(--muted)}
.xp-muted{font-size:13px;color:var(--muted)}
.xp-card{margin-top:24px;padding:20px;border:1px solid var(--xp-line);border-radius:14px;background:var(--xp-tint)}
.xp-card--active{border-color:var(--xp-accent)}
.xp-label{margin:0 0 8px;font-size:13px;color:var(--muted)}
.xp-clue{margin:0 0 16px;padding:0 0 0 14px;border-left:3px solid var(--xp-accent);font-size:16px;line-height:1.55;font-style:italic;color:var(--ink)}
.xp-steps{margin:0 0 18px;padding-left:20px;display:grid;gap:6px;font-size:13px;line-height:1.5;color:var(--ink-light)}
.xp-actions{display:grid;gap:8px}
.xp-title{margin:0 0 4px;font-size:16px;font-weight:600;color:var(--ink)}
.xp-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:10px 16px;border-radius:10px;border:1px solid transparent;font:inherit;font-size:14px;font-weight:600;text-decoration:none;cursor:pointer;transition:filter .15s,background .15s}
.xp-btn--solid{background:var(--xp-accent);color:var(--xp-on)}
.xp-btn--solid:hover{filter:brightness(.94)}
.xp-btn--ghost{background:transparent;border-color:var(--xp-line);color:var(--ink)}
.xp-btn--ghost:hover{background:var(--xp-tint)}
.xp-btn:focus-visible,.xp-marker:focus-visible,.xp-trail-item:focus-visible{outline:2px solid var(--xp-accent);outline-offset:2px}
.xp-status{display:flex;align-items:center;gap:8px;margin:14px 0 0;font-size:13px;color:var(--muted)}
.xp-alert{display:flex;align-items:center;gap:10px;margin-top:20px;padding:12px 14px;border-radius:10px;border:1px solid #d9770655;background:#d9770614;font-size:13px;color:var(--ink)}
.xp-alert button{margin-left:auto;display:inline-flex;align-items:center;gap:6px;background:none;border:0;font:inherit;font-weight:600;color:inherit;cursor:pointer;text-decoration:underline}
.xp-scanned{display:flex;align-items:center;gap:14px}
.xp-scanned-icon{display:grid;place-items:center;width:40px;height:40px;border-radius:50%;background:var(--xp-accent);color:var(--xp-on);animation:xp-pop .35s ease-out}
.xp-trail-wrap{margin-top:28px}
.xp-trail-title{margin:0 0 8px;font-size:15px;font-weight:600;color:var(--ink)}
.xp-trail{list-style:none;margin:0;padding:0;display:grid;gap:2px}
.xp-trail-item{display:flex;align-items:center;gap:12px;width:100%;padding:10px;border:0;border-radius:10px;background:transparent;font:inherit;text-align:left;color:var(--ink)}
button.xp-trail-item{cursor:pointer}
button.xp-trail-item:hover{background:var(--xp-tint)}
.xp-trail-item--locked{color:var(--muted)}
.xp-trail-text{display:grid;flex:1;min-width:0}
.xp-trail-main{font-size:14px;font-weight:500}
.xp-mark{display:grid;place-items:center;width:28px;height:28px;border-radius:50%;flex-shrink:0;font-size:12px;font-weight:700;border:1.5px solid var(--xp-line);color:var(--muted)}
.xp-mark--done{background:var(--xp-accent);border-color:var(--xp-accent);color:var(--xp-on)}
.xp-mark--current{border-color:var(--xp-accent);color:var(--ink);box-shadow:0 0 0 3px var(--xp-tint)}
.xp-complete{display:grid;gap:12px}
.xp-complete-head{display:flex;align-items:center;gap:10px;font-size:17px;font-weight:600;color:var(--ink)}
.xp-marker{position:absolute;transform:translate(-50%,-50%);z-index:5;display:grid;place-items:center;width:40px;height:40px;padding:0;border-radius:50%;border:2px solid var(--xp-accent);background:#fff;color:#14181c;font:inherit;font-size:13px;font-weight:700;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.28);transition:scale .15s ease,background .2s}
.xp-marker:hover{scale:1.1}
.xp-marker--sm{width:10px;height:10px;font-size:0;background:var(--xp-accent);border-color:rgba(255,255,255,.7)}
.xp-marker.is-done{background:var(--xp-accent);color:var(--xp-on);border-color:#fff}
.xp-marker.is-current{width:16px;height:16px;z-index:10;background:var(--xp-accent);color:var(--xp-on);border:2.5px solid #fff;box-shadow:0 2px 10px rgba(0,0,0,.35);animation:xp-pulse 2s ease-in-out infinite;font-size:0}
.xp-marker.is-current::after{display:none}
.xp-hint{margin:16px 0 0;text-align:center;font-size:13px;color:var(--muted)}
.xp-arrows{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible}
.xp-label-chip{position:absolute;transform:translate(-50%,-50%);z-index:8;display:grid;place-items:center;min-width:24px;height:24px;padding:0 7px;border-radius:5px;font:inherit;font-size:11px;font-weight:800;color:#fff;box-shadow:0 1px 5px rgba(0,0,0,.45);pointer-events:none;white-space:nowrap;line-height:24px}
.xp-label-chip--done{opacity:.85}
.xp-label-chip--current{z-index:12}
@keyframes xp-pulse{0%,100%{box-shadow:0 2px 10px rgba(0,0,0,.35),0 0 0 0 color-mix(in srgb,var(--xp-accent) 55%,transparent)}60%{box-shadow:0 2px 10px rgba(0,0,0,.35),0 0 0 10px transparent}}
.xp-modal{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:24px;background:rgba(8,10,12,.82);backdrop-filter:blur(6px)}
.xp-qr-card{display:grid;gap:14px;justify-items:center;width:min(340px,100%);padding:24px;border-radius:20px;background:#fff;color:#14181c;text-align:center;animation:xp-pop .25s ease-out}
.xp-qr-frame{padding:12px;border-radius:16px;border:3px solid var(--xp-accent);background:#fff}
.xp-qr-card .xp-status{margin:0;color:#4b5563}
.xp-qr-card .xp-btn{width:100%}
.xp-qr-side{display:grid;gap:12px;justify-items:center;text-align:center}
@keyframes xp-blink{0%,100%{opacity:1}50%{opacity:.35}}
@keyframes xp-pop{from{transform:scale(.9);opacity:0}to{transform:scale(1);opacity:1}}
@media (prefers-reduced-motion:reduce){.xp-dot--live,.xp-scanned-icon,.xp-qr-card{animation:none}.xp-marker{transition:none}.xp-seg{transition:none}.xp-marker.is-current{animation:none}}
`

// ── Small shared pieces ────────────────────────────────────────────────────

function ProgressSegments({ total, count, label }: { total: number; count: number; label: string }) {
  return (
    <>
      <div className="xp-progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={count}>
        {Array.from({ length: total }).map((_, i) => (
          <span key={i} className={`xp-seg${i < count ? ' on' : ''}`} />
        ))}
      </div>
      <p className="xp-count">{count} of {total} {label}</p>
    </>
  )
}

function LiveStatus({ connection }: { connection: Connection }) {
  const text = connection === 'live' ? '' : connection === 'offline' ? 'Connection lost. Reconnecting…' : 'Connecting…'
  return <p className="xp-status">{text}</p>
}

// ── Chapter Card Deck ──────────────────────────────────────────────────────

const CARD_STYLES = `
.ccd-overlay{position:fixed;inset:0;z-index:900;display:grid;place-items:center;padding:20px;background:rgba(8,10,12,.75);backdrop-filter:blur(6px)}
.ccd-scene{perspective:1200px;width:min(480px,100%)}
.ccd-flipper{position:relative;transform-style:preserve-3d;animation:none}
.ccd-flipper.spinning{animation:ccd-spin .65s cubic-bezier(.4,0,.2,1) forwards}
.ccd-flipper.chapter-spinning{animation:ccd-spin-big .7s cubic-bezier(.4,0,.2,1) forwards}
@keyframes ccd-spin{0%{transform:rotateY(0deg)}100%{transform:rotateY(360deg)}}
@keyframes ccd-spin-big{0%{transform:rotateY(0deg) scale(1)}40%{transform:rotateY(180deg) scale(.92)}100%{transform:rotateY(360deg) scale(1)}}
.ccd-card{backface-visibility:hidden;border-radius:20px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.35);background:#fff}
.ccd-header{display:flex;align-items:center;justify-content:space-between;padding:16px 18px 0}
.ccd-chapter-badge{display:inline-flex;align-items:center;gap:7px;font-size:12px;font-weight:700;letter-spacing:.5px;color:var(--xp-accent)}
.ccd-close{display:grid;place-items:center;width:34px;height:34px;border-radius:50%;border:0;background:rgba(0,0,0,.07);color:inherit;cursor:pointer}
.ccd-close:hover{background:rgba(0,0,0,.12)}
.ccd-body{padding:18px 20px 14px;min-height:220px;display:grid;align-content:start;gap:10px}
.ccd-headline{margin:0;font-size:17px;font-weight:700;color:#14181c;line-height:1.3}
.ccd-date{margin:0;font-size:12px;color:#68736d}
.ccd-text{margin:0;font-size:15px;line-height:1.65;color:#2b342e}
.ccd-dots{display:flex;justify-content:center;gap:7px;padding:12px 0 4px}
.ccd-dot{width:8px;height:8px;border-radius:50%;background:#dde3de;transition:background .25s,transform .25s}
.ccd-dot.active{background:var(--xp-accent);transform:scale(1.25)}
.ccd-footer{padding:14px 20px 20px;display:flex;align-items:center;justify-content:space-between;border-top:1px solid #edf0ee}
.ccd-counter{font-size:12px;color:#68736d}
.ccd-next-btn{display:inline-flex;align-items:center;gap:7px;padding:10px 20px;border-radius:10px;border:0;background:var(--xp-accent);color:var(--xp-on);font:inherit;font-size:14px;font-weight:700;cursor:pointer;transition:filter .15s}
.ccd-next-btn:hover{filter:brightness(.9)}
.ccd-next-btn:disabled{opacity:.5;cursor:not-allowed}
.ccd-prev-btn{display:inline-flex;align-items:center;gap:7px;padding:10px 14px;border-radius:10px;border:1px solid #dde3de;background:transparent;color:#2b342e;font:inherit;font-size:14px;font-weight:600;cursor:pointer;transition:filter .15s}
.ccd-prev-btn:hover{background:#f5f7f5}
.ccd-prev-btn:disabled{opacity:.4;cursor:not-allowed}
@media(prefers-reduced-motion:reduce){.ccd-flipper.spinning,.ccd-flipper.chapter-spinning{animation-duration:.01ms}}
`

function splitIntoTalkingPoints(body: string): string[] {
  const paras = body.split('\n\n').map((p) => p.trim()).filter(Boolean)
  if (paras.length <= 4) return paras
  const result = paras.slice(0, 3)
  result.push(paras.slice(3).join('\n\n'))
  return result
}
interface ChapterCardDeckProps {
  monument: Monument
  hotspot: Hotspot
  story: Story | undefined
  onClose: () => void
  accentColor?: string
  nav?: { onPrev: () => void; onNext: () => void; hasPrev: boolean; hasNext: boolean }
  action?: { label: string; onClick: () => void }
}

// Build an interleaved sequence of slides: [text0, image0, text1, image1, ...]
// A slide is either { type: 'text', pointIdx: number } or { type: 'image', src: string, pointIdx: number }
type Slide =
  | { type: 'text'; pointIdx: number }
  | { type: 'image'; src: string; pointIdx: number }

function buildSlides(talkingPoints: string[], story: Story | undefined): Slide[] {
  const images: string[] = story?.pointImages ?? (story?.cardImage ? [story.cardImage] : [])
  const slides: Slide[] = []
  for (let i = 0; i < talkingPoints.length; i++) {
    slides.push({ type: 'text', pointIdx: i })
    // insert image after this point if one exists for this index
    // if fewer images than points, the last image repeats for remaining points
    // if no images at all, skip
    if (images.length > 0) {
      const src = images[i] ?? images[images.length - 1]
      slides.push({ type: 'image', src, pointIdx: i })
    }
  }
  return slides
}

function ChapterCardDeck({ monument, hotspot, story, onClose, accentColor = '#168447', nav, action }: ChapterCardDeckProps) {
  const talkingPoints = useMemo(() => splitIntoTalkingPoints(story?.body || 'Story content — editorial review required.'), [story?.body])
  const slides = useMemo(() => buildSlides(talkingPoints, story), [talkingPoints, story])
  const total = slides.length
  // pointDotCount = number of text slides (for the dot indicators)
  const textSlides = useMemo(() => slides.filter((s) => s.type === 'text'), [slides])

  const [slideIndex, setSlideIndex] = useState(0)
  const [displaySlideIndex, setDisplaySlideIndex] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const [chapterSpinning, setChapterSpinning] = useState(false)
  const [spinKey, setSpinKey] = useState(0)
  const [pendingAction, setPendingAction] = useState<{ fn: () => void; targetDisplayIdx?: number } | null>(null)
  const midTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const nextBtnRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    setSlideIndex(0); setDisplaySlideIndex(0); setSpinning(false); setChapterSpinning(false)
    setPendingAction(null); setSpinKey((k) => k + 1)
    if (midTimerRef.current) clearTimeout(midTimerRef.current)
  }, [hotspot.id])

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    nextBtnRef.current?.focus()
    return () => { document.body.style.overflow = prevOverflow; prev?.focus?.(); if (midTimerRef.current) clearTimeout(midTimerRef.current) }
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  function handleSpinEnd() {
    if (!spinning && !chapterSpinning) return
    if (midTimerRef.current) clearTimeout(midTimerRef.current)
    setSpinning(false); setChapterSpinning(false); setSpinKey((k) => k + 1)
    if (pendingAction) {
      const { fn, targetDisplayIdx } = pendingAction
      setPendingAction(null)
      if (targetDisplayIdx !== undefined) setDisplaySlideIndex(targetDisplayIdx)
      fn()
    }
  }

  function handleNext() {
    if (spinning || chapterSpinning) return
    const isLast = slideIndex >= total - 1
    if (!isLast) {
      const nextIdx = slideIndex + 1
      midTimerRef.current = setTimeout(() => setDisplaySlideIndex(nextIdx), 325)
      setSpinning(true)
      setPendingAction({ fn: () => setSlideIndex(nextIdx), targetDisplayIdx: nextIdx })
    } else {
      const chapterAction = action ? action.onClick : nav?.hasNext ? nav.onNext : onClose
      setChapterSpinning(true)
      setPendingAction({ fn: chapterAction })
    }
  }

  function handlePrev() {
    if (spinning || chapterSpinning) return
    if (slideIndex > 0) {
      const prevIdx = slideIndex - 1
      midTimerRef.current = setTimeout(() => setDisplaySlideIndex(prevIdx), 325)
      setSpinning(true)
      setPendingAction({ fn: () => setSlideIndex(prevIdx), targetDisplayIdx: prevIdx })
    } else if (nav?.hasPrev) { nav.onPrev() }
  }

  const isLast = slideIndex >= total - 1
  const isLastChapter = action ? false : !nav?.hasNext
  const nextLabel = isLast ? (action ? action.label : isLastChapter ? 'Finish' : 'Next Chapter') : 'Next'

  const currentSlide = slides[displaySlideIndex] ?? slides[0]
  // Active dot = the pointIdx of the current slide's underlying text point
  const activeDotIdx = currentSlide.pointIdx

  return (
    <div className="ccd-overlay" style={scopeStyle(accentColor)} role="dialog" aria-modal="true" aria-label={`${hotspot.chapter}: ${hotspot.label}`} onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <style>{CARD_STYLES}</style>
      <div className="ccd-scene">
        <div key={spinKey} className={`ccd-flipper${spinning ? ' spinning' : ''}${chapterSpinning ? ' chapter-spinning' : ''}`} onAnimationEnd={handleSpinEnd}>
          <div className="ccd-card">
            <div className="ccd-header">
              <span className="ccd-chapter-badge">
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--xp-accent)', display: 'inline-block' }} aria-hidden="true" />
                {hotspot.chapter} · {hotspot.label}
              </span>
              <button className="ccd-close" onClick={onClose} aria-label="Close"><X size={16} /></button>
            </div>
            <div className="ccd-body">
              {currentSlide.type === 'text' ? (
                <>
                  {currentSlide.pointIdx === 0 && (
                    <>
                      <h2 className="ccd-headline">{story?.headline || hotspot.label}</h2>
                      {story?.dateLabel && <p className="ccd-date">{story.dateLabel}</p>}
                    </>
                  )}
                  <p className="ccd-text">{talkingPoints[currentSlide.pointIdx]}</p>
                </>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '4px 0' }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={currentSlide.src}
                    alt={`Illustration for ${story?.headline || hotspot.label} — point ${currentSlide.pointIdx + 1}`}
                    style={{ width: '100%', borderRadius: 10, maxHeight: 260, objectFit: 'cover', display: 'block' }}
                  />
                  <p style={{ margin: 0, fontSize: 12, color: '#68736d', textAlign: 'center' }}>
                    {story?.dateLabel}
                  </p>
                </div>
              )}
            </div>
            <div className="ccd-dots" aria-hidden="true">
              {textSlides.map((_, i) => (
                <span key={i} className={`ccd-dot${i === activeDotIdx ? ' active' : ''}`} />
              ))}
            </div>
            <div className="ccd-footer">
              <button className="ccd-prev-btn" onClick={handlePrev} disabled={slideIndex === 0 && !nav?.hasPrev} aria-label={slideIndex === 0 ? 'Previous chapter' : 'Previous'}>
                <ChevronLeft size={16} />{slideIndex === 0 ? 'Prev' : 'Back'}
              </button>
              <span className="ccd-counter" aria-live="polite">{slideIndex + 1} / {total}</span>
              <button ref={nextBtnRef} className="ccd-next-btn" onClick={handleNext} disabled={spinning || chapterSpinning} aria-label={nextLabel}>
                {nextLabel}{isLast ? <ArrowRight size={16} /> : <ChevronRight size={16} />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── QR modal ───────────────────────────────────────────────────────────────

function QRModal({ monument, hotspot, connection, onClose }: { monument: Monument; hotspot: Hotspot; connection: Connection; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); previous?.focus?.() }
  }, [onClose])
  return (
    <div className="xp-modal" role="dialog" aria-modal="true" aria-label="QR code to scan" onClick={onClose}>
      <div className="xp-qr-card" onClick={(e) => e.stopPropagation()}>
        <div className="xp-qr-frame"><HotspotQRCode slug={monument.slug} hotspotId={hotspot.id} size={208} bgColor="#ffffff" fgColor="#101418" /></div>
        <div>
          <p style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Scan with your phone</p>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#4b5563' }}>Open your camera and point it at the code.</p>
        </div>
        <LiveStatus connection={connection} />
        <button ref={closeRef} className="xp-btn xp-btn--ghost" style={{ color: '#14181c' }} onClick={onClose}>Close</button>
      </div>
    </div>
  )
}

// ── Participant explore ────────────────────────────────────────────────────
//
// Flow:
//   1. Gate QR scan saves '__access__' to DB → participant now has access
//   2. Chapter 1 is immediately available (no scan needed for ch1 itself)
//   3. Participant reads chapter 1 card deck → finishing it saves hotspot_id to DB
//   4. Chapter 2 unlocks → participant scans its QR to continue (or it auto-opens)
//   5. Repeat until all chapters done → "Start challenge" appears
//
// The DB is the single source of truth. WebSocket syncs across devices.

interface ParticipantExploreProps {
  monument: Monument
  accentColor: string
  justUnlockedId?: string
}

function ParticipantExplore({ monument, accentColor, justUnlockedId }: ParticipantExploreProps) {
  const router = useRouter()
  const sortedHotspots = useMemo(() => [...monument.hotspots].sort((a, b) => a.displayOrder - b.displayOrder), [monument.hotspots])
  const total = sortedHotspots.length

  // completed = hotspot IDs saved in DB (chapters the user has finished reading)
  const [completed, setCompleted] = useState<Set<string>>(new Set())
  // hasAccess = participant scanned the gate QR (__access__ record in DB)
  const [hasAccess, setHasAccess] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [connection, setConnection] = useState<Connection>('connecting')
  // activeChapter = index into sortedHotspots for the chapter currently being read
  const [activeChapter, setActiveChapter] = useState<number | null>(null)

  const completedRef = useRef(completed)
  completedRef.current = completed
  const reloadRef = useRef<() => void>(() => {})
  const justUnlockedRef = useRef(justUnlockedId)

  // Derived: the current chapter to work on is the first one not yet completed
  const currentIdx = sortedHotspots.findIndex((h) => !completed.has(h.id))
  const currentHotspot = currentIdx >= 0 ? sortedHotspots[currentIdx] : null
  const allCompleted = currentIdx === -1

  // ── Load from DB + setup WebSocket ────────────────────────────────────────
  useEffect(() => {
    const player = getClientSession()
    if (!player) { setLoading(false); return }

    let isMounted = true
    let ws: ReturnType<typeof getWebSocketClient> | null = null
    let removeReconnectCb: (() => void) | null = null
    const validIds = new Set(sortedHotspots.map((h) => h.id))

    async function loadProgress(showSpinner = true) {
      if (showSpinner && isMounted) setLoading(true)
      try {
        const res = await fetch(`/api/progress?monumentSlug=${monument.slug}`, { cache: 'no-store' })
        if (!res.ok) throw new Error(`Progress fetch failed (${res.status})`)
        const { progress } = await res.json()
        if (!isMounted) return

        const ids = new Set<string>()
        let access = false
        for (const p of progress as Array<{ hotspot_id: string }>) {
          if (p.hotspot_id === '__access__') { access = true }
          else if (validIds.has(p.hotspot_id)) { ids.add(p.hotspot_id); markHotspotExplored(monument.slug, p.hotspot_id) }
        }
        setCompleted(ids)
        setHasAccess(access)
        setLoadError(false)

        // Clean the URL if we arrived with ?unlocked=
        const unlockId = justUnlockedRef.current
        if (unlockId) {
          justUnlockedRef.current = undefined
          router.replace(`/monuments/${monument.slug}/explore`, { scroll: false })
        }
      } catch (err) {
        console.error('[Explore] loadProgress error:', err)
        if (isMounted && showSpinner) setLoadError(true)
      } finally {
        if (isMounted && showSpinner) setLoading(false)
      }
    }
    reloadRef.current = () => loadProgress(true)

    async function setupWebSocket() {
      if (!player) return
      try {
        ws = getWebSocketClient(player.id, player.displayName)
        await ws.connect()
        if (!isMounted) return
        setConnection('live')
        ws.joinMonument(monument.slug)
        removeReconnectCb = ws.onReconnectFetch(() => { if (isMounted) loadProgress(false) })

        ws.onHotspotUnlocked((data: { monumentSlug: string; hotspotId: string }) => {
          if (!isMounted || data.monumentSlug !== monument.slug) return
          if (data.hotspotId === '__access__') { setHasAccess(true); return }
          const hotspot = sortedHotspots.find((h) => h.id === data.hotspotId)
          if (!hotspot || completedRef.current.has(hotspot.id)) return
          markHotspotExplored(monument.slug, hotspot.id)
          setCompleted((prev) => new Set(prev).add(hotspot.id))
        })
        ws.onConnect(() => isMounted && setConnection('live'))
        ws.onDisconnect(() => isMounted && setConnection('offline'))
      } catch {
        if (isMounted) setConnection('offline')
      }
    }

    loadProgress()
    setupWebSocket()
    return () => {
      isMounted = false
      removeReconnectCb?.()
      if (ws) { ws.off('hotspot:unlocked'); ws.off('connect'); ws.off('disconnect') }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monument.slug, sortedHotspots])

  // ── Complete a chapter: save to DB, update state, broadcast ──────────────
  async function completeChapter(hotspotId: string) {
    const player = getClientSession()
    if (!player) return
    try {
      await fetch('/api/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ monumentSlug: monument.slug, hotspotId }),
      })
      markHotspotExplored(monument.slug, hotspotId)
      setCompleted((prev) => new Set(prev).add(hotspotId))
      try {
        const ws = getWebSocketClient(player.id, player.displayName)
        ws.sendScannerDetection(monument.slug, hotspotId)
      } catch { /* non-fatal */ }
    } catch (err) {
      console.error('[Explore] completeChapter error:', err)
    }
  }

  // Called when user finishes reading a chapter card deck
  async function finishChapter(hotspotId: string) {
    setActiveChapter(null)
    await completeChapter(hotspotId)
  }

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', alignContent: 'center', gap: 12 }}>
        <span className="spinner spinner--lg" aria-hidden="true" />
        <p className="xp-muted" role="status">Loading your progress…</p>
      </div>
    )
  }

  // ── Gate screen: participant hasn't scanned the access QR yet ──────────────
  if (!hasAccess) {
    return (
      <div className="xp-scope" style={{ ...scopeStyle(accentColor), minHeight: '100vh', background: 'var(--bg, #f8f9fa)' }}>
        <style>{STYLES}</style>
        <style>{`
          .gate-layout { min-height: 100vh; display: grid; grid-template-rows: auto 1fr; }
          .gate-body { display: flex; align-items: center; justify-content: center; padding: 32px 24px; }
          .gate-inner { display: grid; gap: 0; width: 100%; max-width: 900px; grid-template-columns: 1fr; }
          .gate-info { display: grid; gap: 16px; padding: 32px 0 0; text-align: center; justify-items: center; }
          .gate-qr-wrap { display: flex; align-items: center; justify-content: center; padding: 20px 0 0; }
          .gate-chapters { display: none; }
          @media (min-width: 768px) {
            .gate-inner { grid-template-columns: 1fr 1fr; gap: 48px; align-items: center; }
            .gate-info { text-align: left; justify-items: start; padding: 0; order: 1; }
            .gate-qr-wrap { order: 2; padding: 0; flex-direction: column; gap: 16px; }
            .gate-chapters { display: grid; gap: 6px; width: 100%; max-height: 320px; overflow-y: auto; }
          }
        `}</style>
        <SiteHeader className="detail-header explore-fixed-header" left={<Link href={`/monuments/${monument.slug}`} className="text-link"><ArrowLeft size={16} /> Back</Link>} />
        <div className="gate-layout" style={{ paddingTop: 56 }}>
          <div className="gate-body">
            <div className="gate-inner">
              <div className="gate-info">
                <p className="eyebrow" style={{ color: 'var(--ink)', margin: 0 }}>
                  <span className="eyebrow-line" style={{ background: accentColor }} />{monument.subject}
                </p>
                <h1 style={{ margin: 0, fontSize: 'clamp(20px, 4vw, 30px)', fontWeight: 700, color: 'var(--ink)', lineHeight: 1.25 }}>{monument.name}</h1>
                <p style={{ margin: 0, fontSize: 15, color: 'var(--muted)', lineHeight: 1.65, maxWidth: 400 }}>
                  Scan the QR code with your phone to get access. You&apos;ll then explore one chapter at a time.
                </p>
                <div className="gate-chapters">
                  {sortedHotspots.map((h) => (
                    <div key={h.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 10px', borderRadius: 8, background: 'color-mix(in srgb, var(--xp-accent) 6%, transparent)' }}>
                      <span style={{ display: 'grid', placeItems: 'center', width: 24, height: 24, borderRadius: '50%', background: accentColor, color: '#fff', fontSize: 11, fontWeight: 700, flexShrink: 0 }}>{h.displayOrder}</span>
                      <span style={{ fontSize: 13, color: 'var(--ink)' }}>{h.label}</span>
                    </div>
                  ))}
                </div>
                <LiveStatus connection={connection} />
                {loadError && (
                  <div className="xp-alert" role="alert">
                    <AlertCircle size={16} /><span>Couldn&apos;t load your progress.</span>
                    <button type="button" onClick={() => reloadRef.current()}><RefreshCw size={13} /> Retry</button>
                  </div>
                )}
              </div>
              <div className="gate-qr-wrap">
                <div className="xp-qr-frame">
                  <HotspotQRCode slug={monument.slug} hotspotId="__access__" size={240} bgColor="#ffffff" fgColor="#101418" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  // ── Main explore view ────────────────────────────────────────────────────
  const activeHotspot = activeChapter !== null ? sortedHotspots[activeChapter] : null
  const activeStory = activeHotspot ? monument.stories.find((s) => s.hotspotId === activeHotspot.id) : undefined
  // Completed chapters for review nav
  const completedList = sortedHotspots.filter((h) => completed.has(h.id))
  const activeReviewIdx = activeHotspot ? completedList.findIndex((h) => h.id === activeHotspot.id) : -1

  return (
    <main className={`explore-page explore-page--full xp-scope ${monument.accent}`} style={scopeStyle(accentColor)}>
      <style>{STYLES}</style>
      <SiteHeader
        className="detail-header explore-fixed-header"
        left={<Link href={`/monuments/${monument.slug}`} className="text-link"><ArrowLeft size={16} /> Back</Link>}
        right={<span style={{ fontSize: 13, color: 'var(--muted)' }}>{completed.size} / {total}</span>}
      />
      <div className="explorer-layout">
        <aside className="explorer-sidebar">
          <div className="explorer-sidebar-inner">
            <p className="eyebrow" style={{ color: 'var(--ink)' }}>
              <span className="eyebrow-line" style={{ background: accentColor }} />{monument.subject}
            </p>
            <h1 className="explorer-title">{monument.name}</h1>
            <ProgressSegments total={total} count={completed.size} label="chapters completed" />

            {loadError && (
              <div className="xp-alert" role="alert">
                <AlertCircle size={16} /><span>Couldn&apos;t load your progress.</span>
                <button type="button" onClick={() => reloadRef.current()}><RefreshCw size={13} /> Retry</button>
              </div>
            )}

            {allCompleted ? (
              <section className="xp-card xp-card--active xp-complete" aria-live="polite">
                <p className="xp-complete-head"><CheckCircle2 size={22} style={{ flexShrink: 0 }} /> All chapters completed</p>
                <p className="xp-muted" style={{ margin: 0, lineHeight: 1.6 }}>
                  You&apos;ve finished every chapter of {monument.name}. Ready for the challenge?
                </p>
                <button type="button" className="xp-btn xp-btn--solid" onClick={() => router.push(`/challenge/${monument.slug}/instructions`)}>
                  Start the challenge <ArrowRight size={16} />
                </button>
              </section>
            ) : currentHotspot ? (
              <section className="xp-card xp-card--active" aria-live="polite">
                <p className="xp-label">Chapter {currentHotspot.displayOrder} of {total}</p>
                <blockquote className="xp-clue">{currentHotspot.metaphor}</blockquote>
                <p className="xp-muted" style={{ margin: 0, lineHeight: 1.6 }}>
                  Tap the marker on the portrait or the button below to read this chapter. Finishing it unlocks the next one.
                </p>
                <div className="xp-actions" style={{ marginTop: 14 }}>
                  <button type="button" className="xp-btn xp-btn--solid" onClick={() => setActiveChapter(currentIdx)}>
                    Read Chapter {currentHotspot.displayOrder} <ArrowRight size={16} />
                  </button>
                </div>
                <LiveStatus connection={connection} />
              </section>
            ) : null}

            {/* Chapter trail — shows progress, locked chapters stay locked */}
            <div className="xp-trail-wrap">
              <h2 className="xp-trail-title">Chapters</h2>
              <ul className="xp-trail">
                {sortedHotspots.map((h, idx) => {
                  const done = completed.has(h.id)
                  const isCurrent = h.id === currentHotspot?.id
                  const isLocked = !done && !isCurrent
                  if (done) {
                    return (
                      <li key={h.id}>
                        <button type="button" className="xp-trail-item" onClick={() => setActiveChapter(idx)} aria-label={`Review ${h.chapter}: ${h.label}`}>
                          <span className="xp-mark xp-mark--done"><Check size={14} /></span>
                          <span className="xp-trail-text">
                            <span className="xp-trail-main">{h.label}</span>
                            <span className="xp-muted">{h.chapter}</span>
                          </span>
                          <ChevronRight size={16} style={{ color: 'var(--muted)' }} aria-hidden="true" />
                        </button>
                      </li>
                    )
                  }
                  return (
                    <li key={h.id}>
                      <div className={`xp-trail-item ${isCurrent ? '' : 'xp-trail-item--locked'}`}>
                        <span className={`xp-mark${isCurrent ? ' xp-mark--current' : ''}`}>
                          {isCurrent ? h.displayOrder : <Lock size={12} />}
                        </span>
                        <span className="xp-trail-text">
                          <span className="xp-trail-main">Chapter {h.displayOrder}</span>
                          <span className="xp-muted">{isCurrent ? 'Read this one next' : 'Locked'}</span>
                        </span>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          </div>
        </aside>

        {/* Portrait — only the CURRENT chapter marker shows, pulsing with arrow */}
        <div className="explorer-portrait-wrap">
          <div className="explorer-portrait-container">
            <div className="explorer-portrait-bg" aria-label={`${monument.subject} portrait`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={monument.image} alt={monument.subject} className="portrait-image" draggable={false} style={{ objectFit: 'contain', objectPosition: 'center' }} />
              {currentHotspot && (
                <>
                  {/* SVG arrow from label to dot */}
                  <svg className="xp-arrows" viewBox="0 0 100 100" preserveAspectRatio="none">
                    <defs>
                      <marker id="xp-ah-part" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto">
                        <path d="M0,0 L6,3 L0,6 Z" fill={accentColor} />
                      </marker>
                    </defs>
                    {(() => {
                      const h = currentHotspot
                      const lx = h.lx ?? h.x
                      const ly = h.ly ?? h.y
                      const dx = h.x - lx
                      const dy = h.y - ly
                      const len = Math.sqrt(dx * dx + dy * dy) || 1
                      const ex = h.x - (dx / len) * 1.5
                      const ey = h.y - (dy / len) * 1.5
                      return <line x1={lx} y1={ly} x2={ex} y2={ey} stroke={accentColor} strokeWidth="0.4" strokeOpacity={0.75} markerEnd="url(#xp-ah-part)" />
                    })()}
                  </svg>
                  {/* Number label at lx/ly — clickable */}
                  <button
                    type="button"
                    className="xp-label-chip xp-label-chip--current"
                    style={{ left: `${currentHotspot.lx ?? currentHotspot.x}%`, top: `${currentHotspot.ly ?? currentHotspot.y}%`, background: accentColor, border: 'none', cursor: 'pointer', pointerEvents: 'auto' }}
                    onClick={() => setActiveChapter(currentIdx)}
                    aria-label={`Read chapter ${currentHotspot.displayOrder}: ${currentHotspot.label}`}
                  >
                    {currentHotspot.displayOrder}
                  </button>
                  {/* Small pulsing dot at the actual hotspot position */}
                  <button
                    type="button"
                    className="xp-marker is-current"
                    style={{ left: `${currentHotspot.x}%`, top: `${currentHotspot.y}%` }}
                    onClick={() => setActiveChapter(currentIdx)}
                    aria-label={`Read chapter ${currentHotspot.displayOrder}: ${currentHotspot.label}`}
                    data-ar-marker={`hotspot-${currentHotspot.id}`}
                  />
                </>
              )}
            </div>
          </div>
          {!allCompleted && <p className="xp-hint">Tap the numbered marker to read the chapter.</p>}
        </div>
      </div>

      {/* Chapter card deck — reading mode */}
      {activeHotspot && (
        <ChapterCardDeck
          key={activeHotspot.id}
          monument={monument}
          hotspot={activeHotspot}
          story={activeStory}
          accentColor={accentColor}
          onClose={() => setActiveChapter(null)}
          {...(completed.has(activeHotspot.id)
            ? {
                // Review mode — completed chapter, just browsing
                nav: {
                  onPrev: () => { const t = completedList[activeReviewIdx - 1]; if (t) setActiveChapter(sortedHotspots.indexOf(t)) },
                  onNext: () => { const t = completedList[activeReviewIdx + 1]; if (t) setActiveChapter(sortedHotspots.indexOf(t)) },
                  hasPrev: activeReviewIdx > 0,
                  hasNext: activeReviewIdx >= 0 && activeReviewIdx < completedList.length - 1,
                },
              }
            : {
                // Reveal mode — first time reading, finishing completes the chapter
                action: {
                  label: currentHotspot ? (allCompleted ? 'Finish' : 'Complete chapter') : 'Finish',
                  onClick: () => finishChapter(activeHotspot.id),
                },
              })}
        />
      )}
    </main>
  )
}

// ── Organizer explorer ─────────────────────────────────────────────────────

function OrganizerExplore({ monument, accentColor }: { monument: Monument; accentColor: string }) {
  const [exploredIds, setExploredIds] = useState<string[]>([])
  const [activeHotspot, setActiveHotspot] = useState<Hotspot | null>(null)
  const isComplete = exploredIds.length >= monument.hotspots.length

  useEffect(() => {
    fetch(`/api/progress?monumentSlug=${monument.slug}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data?.progress) return
        const dbIds: string[] = data.progress.map((p: { hotspot_id: string }) => p.hotspot_id).filter((id: string) => id !== '__access__')
        dbIds.forEach((id: string) => markHotspotExplored(monument.slug, id))
        setExploredIds(dbIds)
      })
      .catch(() => { setExploredIds(getExploredHotspots(monument.slug)) })
  }, [monument.slug])

  const sortedHotspots = useMemo(() => [...monument.hotspots].sort((a, b) => a.displayOrder - b.displayOrder), [monument.hotspots])
  const nextTarget = sortedHotspots.find((h) => !exploredIds.includes(h.id))

  function openHotspot(hotspot: Hotspot) {
    setActiveHotspot(hotspot)
    if (!exploredIds.includes(hotspot.id)) { markHotspotExplored(monument.slug, hotspot.id); setExploredIds((prev) => [...prev, hotspot.id]) }
  }

  const activeIdx = activeHotspot ? sortedHotspots.findIndex((h) => h.id === activeHotspot.id) : -1
  const activeStory = activeHotspot ? monument.stories.find((s) => s.hotspotId === activeHotspot.id) : undefined

  function navigatePanel(direction: 'prev' | 'next') {
    const target = sortedHotspots[activeIdx + (direction === 'prev' ? -1 : 1)]
    if (target) openHotspot(target)
  }

  return (
    <main className={`explore-page explore-page--full xp-scope ${monument.accent}`} style={scopeStyle(accentColor)}>
      <style>{STYLES}</style>
      <SiteHeader
        className="detail-header explore-fixed-header"
        left={<Link href={`/monuments/${monument.slug}`} className="text-link"><ArrowLeft size={16} /> Monument</Link>}
        right={<span style={{ fontSize: 13, color: 'var(--muted)' }}>{exploredIds.length} / {monument.hotspots.length} explored</span>}
      />
      <div className="explorer-layout">
        <aside className="explorer-sidebar">
          <div className="explorer-sidebar-inner">
            <p className="eyebrow" style={{ color: 'var(--ink)' }}>
              <span className="eyebrow-line" style={{ background: accentColor }} />{monument.subject}
            </p>
            <h1 className="explorer-title">{monument.name}</h1>
            <ProgressSegments total={monument.hotspots.length} count={exploredIds.length} label="chapters explored" />

            {isComplete ? (
              <section className="xp-card xp-card--active xp-complete" aria-live="polite">
                <p className="xp-complete-head"><CheckCircle2 size={22} style={{ flexShrink: 0 }} /> All chapters explored</p>
                <Link href={`/challenge/${monument.slug}/instructions`} className="xp-btn xp-btn--solid">View challenge setup <ArrowRight size={16} /></Link>
              </section>
            ) : nextTarget && (
              <section className="xp-card xp-card--active xp-qr-side">
                <div>
                  <p className="xp-label" style={{ margin: 0 }}>Next marker to scan</p>
                  <p className="xp-title" style={{ margin: '4px 0 0' }}>{nextTarget.chapter}: {nextTarget.label}</p>
                </div>
                <div className="xp-qr-frame"><HotspotQRCode slug={monument.slug} hotspotId={nextTarget.id} size={168} bgColor="#ffffff" fgColor="#101418" /></div>
                <p className="xp-muted" style={{ margin: 0 }}>Participants scan this with their phones.</p>
              </section>
            )}

            <div className="chapter-list-explorer" style={{ marginTop: 24 }}>
              {sortedHotspots.map((hotspot) => {
                const explored = exploredIds.includes(hotspot.id)
                const active = activeHotspot?.id === hotspot.id
                return (
                  <button key={hotspot.id} className={`chapter-item${explored ? ' explored' : ''}${active ? ' active' : ''}`} onClick={() => openHotspot(hotspot)} aria-label={`${hotspot.chapter}: ${hotspot.label}${explored ? ' (explored)' : ''}`} style={active ? { borderLeftColor: accentColor } : undefined}>
                    <span className="chapter-item-number" style={{ color: 'var(--ink)' }}>{String(hotspot.displayOrder).padStart(2, '0')}</span>
                    <span className="chapter-item-label">{hotspot.label}</span>
                    {explored ? <CheckCircle2 size={15} style={{ color: accentColor, flexShrink: 0 }} aria-hidden="true" /> : <div className="chapter-item-dot" aria-hidden="true" />}
                  </button>
                )
              })}
            </div>
          </div>
        </aside>

        <div className="explorer-portrait-wrap">
          <div className="explorer-portrait-container">
            <div className="explorer-portrait-bg" aria-label={`${monument.subject} portrait`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={monument.image} alt={monument.subject} className="portrait-image" draggable={false} style={{ objectFit: 'contain', objectPosition: 'center' }} />
              {/* SVG arrows from labels to dots */}
              <svg className="xp-arrows" viewBox="0 0 100 100" preserveAspectRatio="none">
                <defs>
                  <marker id="xp-ah-org" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto">
                    <path d="M0,0 L6,3 L0,6 Z" fill={accentColor} />
                  </marker>
                </defs>
                {sortedHotspots.map((hotspot) => {
                  const explored = exploredIds.includes(hotspot.id)
                  const isNext = nextTarget?.id === hotspot.id
                  if (!explored && !isNext) return null
                  const lx = hotspot.lx ?? hotspot.x
                  const ly = hotspot.ly ?? hotspot.y
                  const dx = hotspot.x - lx
                  const dy = hotspot.y - ly
                  const len = Math.sqrt(dx * dx + dy * dy) || 1
                  const ex = hotspot.x - (dx / len) * 1.5
                  const ey = hotspot.y - (dy / len) * 1.5
                  const isCurrent = isNext && !explored
                  return (
                    <line
                      key={`arrow-${hotspot.id}`}
                      x1={lx} y1={ly} x2={ex} y2={ey}
                      stroke={accentColor}
                      strokeWidth="0.4"
                      strokeOpacity={isCurrent ? 1 : 0.55}
                      markerEnd="url(#xp-ah-org)"
                    />
                  )
                })}
              </svg>
              {/* Number labels at lx/ly — clickable */}
              {sortedHotspots.map((hotspot) => {
                const explored = exploredIds.includes(hotspot.id)
                const isNext = nextTarget?.id === hotspot.id
                if (!explored && !isNext) return null
                const isCurrent = isNext && !explored
                return (
                  <button
                    key={`label-${hotspot.id}`}
                    type="button"
                    className={`xp-label-chip${explored ? ' xp-label-chip--done' : ''}${isCurrent ? ' xp-label-chip--current' : ''}`}
                    style={{
                      left: `${hotspot.lx ?? hotspot.x}%`,
                      top: `${hotspot.ly ?? hotspot.y}%`,
                      background: explored ? `${accentColor}cc` : accentColor,
                      border: 'none',
                      cursor: 'pointer',
                      pointerEvents: 'auto',
                    }}
                    onClick={() => openHotspot(hotspot)}
                    aria-label={`Chapter ${hotspot.displayOrder}: ${hotspot.label}${explored ? ' (explored)' : ''}`}
                  >
                    {hotspot.displayOrder}
                  </button>
                )
              })}
              {/* Dot markers — small clickable dots at x,y only */}
              {sortedHotspots.map((hotspot) => {
                const explored = exploredIds.includes(hotspot.id)
                const isNext = nextTarget?.id === hotspot.id
                if (!explored && !isNext) return null
                const isCurrent = isNext && !explored
                return (
                  <button
                    key={hotspot.id}
                    type="button"
                    className={`xp-marker${isCurrent ? ' is-current' : ' xp-marker--sm is-done'}`}
                    style={{ left: `${hotspot.x}%`, top: `${hotspot.y}%`, fontSize: 0 }}
                    onClick={() => openHotspot(hotspot)}
                    aria-label={`Chapter ${hotspot.displayOrder}: ${hotspot.label}${explored ? ' (explored)' : ''}`}
                    title={`${hotspot.metaphor}: ${hotspot.label}`}
                  />
                )
              })}
              {activeHotspot && (
                <div className="hotspot-active-label" style={{ left: `${activeHotspot.x}%`, top: `${activeHotspot.y + 6}%`, background: accentColor, color: readableOn(accentColor) }}>{activeHotspot.metaphor}</div>
              )}
            </div>
          </div>
          <p className="xp-hint">Tap a numbered marker to open that chapter.</p>
        </div>
      </div>

      {activeHotspot && (
        <ChapterCardDeck
          key={activeHotspot.id}
          monument={monument}
          hotspot={activeHotspot}
          story={activeStory}
          accentColor={accentColor}
          onClose={() => setActiveHotspot(null)}
          nav={{ onPrev: () => navigatePanel('prev'), onNext: () => navigatePanel('next'), hasPrev: activeIdx > 0, hasNext: activeIdx < sortedHotspots.length - 1 }}
        />
      )}
    </main>
  )
}

// ── Route component ────────────────────────────────────────────────────────

export default function ExplorePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = React.use(params)
  const searchParams = useSearchParams()
  const justUnlockedId = searchParams.get('unlocked') ?? undefined
  const [monument, setMonument] = useState<Monument | null>(null)
  const [userRole, setUserRole] = useState<'participant' | 'organizer' | 'admin'>('participant')
  const [ready, setReady] = useState(false)
  const router = useRouter()

  useEffect(() => {
    const player = getClientSession()
    if (!player) { router.replace(`/signin?redirect=/monuments/${slug}/explore`); return }
    const m = getMonument(slug)
    if (!m) { router.replace('/monuments'); return }
    setMonument(m)
    setUserRole(player.userRole)
    setReady(true)
  }, [slug, router])

  if (!ready || !monument) {
    return (<div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}><span className="spinner spinner--lg" aria-label="Loading…" /></div>)
  }

  const accentColor = monument.accent === 'green' ? '#168447' : '#46a9d8'
  return userRole === 'participant' ? (
    <ParticipantExplore monument={monument} accentColor={accentColor} justUnlockedId={justUnlockedId} />
  ) : (
    <OrganizerExplore monument={monument} accentColor={accentColor} />
  )
}
