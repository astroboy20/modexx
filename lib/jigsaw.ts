import type { CSSProperties } from 'react'

// ── Jigsaw constants ─────────────────────────────────────────────────────────
// A fixed 3×4 grid (12 pieces) works for every monument portrait and keeps a
// jigsaw attempt comparable to one quiz attempt (max 100 pts, 10 attempts).
export const JIGSAW_COLS = 3
export const JIGSAW_ROWS = 4
export const JIGSAW_PIECES = JIGSAW_COLS * JIGSAW_ROWS

export const JIGSAW_MAX_SCORE = 100
export const JIGSAW_MISTAKE_PENALTY = 2 // wrong slot per attempt
export const JIGSAW_HINT_PENALTY = 5 // each peek at the full portrait

export function calculateJigsawScore(mistakes: number, hints: number): number {
  const raw = JIGSAW_MAX_SCORE - mistakes * JIGSAW_MISTAKE_PENALTY - hints * JIGSAW_HINT_PENALTY
  return Math.max(0, Math.min(JIGSAW_MAX_SCORE, raw))
}

// Fisher–Yates shuffle of [0..count), always a derangement-friendly random order
export function shuffledPieceIds(count: number = JIGSAW_PIECES): number[] {
  const ids = Array.from({ length: count }, (_, i) => i)
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
  }
  // Avoid starting already-solved (vanishingly unlikely with a shuffle, cheap to guard)
  if (ids.length > 1 && ids.every((id, idx) => id === idx)) {
    ;[ids[0], ids[1]] = [ids[1], ids[0]]
  }
  return ids
}

// Board aspect follows the source portrait (all current portraits are within
// [0.6, 1.25]); extreme aspects are clamped and the slice math below crops
// the overflow exactly like CSS `object-fit: cover`.
export function clampBoardAspect(naturalAspect: number): number {
  if (!Number.isFinite(naturalAspect) || naturalAspect <= 0) return 0.75
  return Math.min(1.25, Math.max(0.6, naturalAspect))
}

function anchorFractions(position?: string): { x: number; y: number } {
  const p = (position ?? 'top center').toLowerCase()
  const x = p.includes('left') ? 0 : p.includes('right') ? 1 : 0.5
  const y = p.includes('top') ? 0 : p.includes('bottom') ? 1 : 0.5
  return { x, y }
}

/**
 * CSS background that renders one jigsaw slice of the monument portrait.
 *
 * The board uses `object-fit: cover` semantics: only a fraction (fw × fh) of
 * the source image is visible inside the board box, offset by the monument's
 * imagePosition anchor. Piece (col,row) must show its sub-rectangle of that
 * visible region, so:
 *   backgroundSize  = rendered full image size relative to the piece box
 *   backgroundPosition = % alignment that lands the slice's top-left corner
 *                        on the piece's top-left corner
 * When boardAspect ≈ imageAspect, fw=fh=1 and this reduces to the familiar
 * `cols*100% × rows*100%` slicing.
 */
export function pieceSliceStyle(opts: {
  image: string
  pieceId: number
  cols?: number
  rows?: number
  imageAspect: number
  boardAspect: number
  imagePosition?: string
}): CSSProperties {
  const cols = opts.cols ?? JIGSAW_COLS
  const rows = opts.rows ?? JIGSAW_ROWS
  const { imageAspect: a, boardAspect: b } = opts

  const fw = Math.min(1, b / a) // visible width fraction of the source
  const fh = Math.min(1, a / b) // visible height fraction of the source
  const anchor = anchorFractions(opts.imagePosition)
  const offX = (1 - fw) * anchor.x
  const offY = (1 - fh) * anchor.y

  const col = opts.pieceId % cols
  const row = Math.floor(opts.pieceId / cols)
  const sx = offX + col * (fw / cols)
  const sy = offY + row * (fh / rows)

  const renderedW = cols / fw // full rendered image width, in piece-widths
  const renderedH = rows / fh
  const posX = renderedW <= 1 ? 0 : Math.min(1, Math.max(0, (sx * renderedW) / (renderedW - 1)))
  const posY = renderedH <= 1 ? 0 : Math.min(1, Math.max(0, (sy * renderedH) / (renderedH - 1)))

  return {
    backgroundImage: `url("${opts.image}")`,
    backgroundSize: `${renderedW * 100}% ${renderedH * 100}%`,
    backgroundPosition: `${posX * 100}% ${posY * 100}%`,
    backgroundRepeat: 'no-repeat',
  }
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
}
