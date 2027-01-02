import type { CSSProperties } from 'react'

// ── Jigsaw constants ─────────────────────────────────────────────────────────
// 48 pieces (6 cols × 8 rows) on the portrait aspect: published solver times
// put a solo 48-piece online puzzle at roughly 7–15 minutes (12 pieces: 2–4
// min), and random piece rotation roughly doubles that again — so a first
// attempt should honestly take ~10 minutes. Kept slightly taller than wide
// to suit portrait photos at every monument's aspect ratio.
export const JIGSAW_COLS = 6
export const JIGSAW_ROWS = 8
export const JIGSAW_PIECES = JIGSAW_COLS * JIGSAW_ROWS

export const JIGSAW_MAX_SCORE = 100
export const JIGSAW_MISTAKE_PENALTY = 2 // wrong slot per attempt
export const JIGSAW_HINT_PENALTY = 5 // each peek at the full portrait
export const JIGSAW_ROTATE_PENALTY = 1 // each piece rotated into place

// Pieces start rotated by a random multiple of 90° (as if tipped out of a
// box). Stored per-attempt so a resumed puzzle keeps its orientations.
export type PieceRotation = 0 | 90 | 180 | 270
export const PIECE_ROTATIONS: PieceRotation[] = [0, 90, 180, 270]

/** Random starting rotation per piece id (0..pieces-1). */
export function shuffledRotations(pieces: number = JIGSAW_PIECES): PieceRotation[] {
  return Array.from({ length: pieces }, () => PIECE_ROTATIONS[Math.floor(Math.random() * 4)])
}

export function calculateJigsawScore(mistakes: number, hints: number, rotationsUsed = 0): number {
  const raw =
    JIGSAW_MAX_SCORE -
    mistakes * JIGSAW_MISTAKE_PENALTY -
    hints * JIGSAW_HINT_PENALTY -
    rotationsUsed * JIGSAW_ROTATE_PENALTY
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

/**
 * Like pieceSliceStyle, but the slice is shown rotated by `rotation`
 * degrees clockwise (0/90/180/270). Computed by remapping the piece
 * rectangle into the rotated full-image coordinate space — no CSS
 * transforms, so the background stays pixel-aligned to the cell.
 */
export function rotatedPieceSliceStyle(
  opts: Parameters<typeof pieceSliceStyle>[0] & { rotation: number },
): CSSProperties {
  const cols = opts.cols ?? JIGSAW_COLS
  const rows = opts.rows ?? JIGSAW_ROWS
  const rotation = ((Math.round(opts.rotation) % 360) + 360) % 360
  if (rotation === 0) return pieceSliceStyle(opts)

  const { imageAspect: a, boardAspect: b } = opts
  const fw = Math.min(1, b / a)
  const fh = Math.min(1, a / b)
  const anchor = anchorFractions(opts.imagePosition)
  const offX = (1 - fw) * anchor.x
  const offY = (1 - fh) * anchor.y

  const col = opts.pieceId % cols
  const row = Math.floor(opts.pieceId / cols)

  // Rendered full image in cell-width units (cell width = 1, height = 1/A)
  const A = (rows * b) / cols
  const Wr = cols / fw
  const Hr = rows / fh / A

  const x0 = Wr * (offX + (col * fw) / cols)
  const y0 = Hr * (offY + (row * fh) / rows)
  const pw = (Wr * fw) / cols
  const ph = (Hr * fh) / rows

  let Wr2: number, Hr2: number, x1: number, y1: number
  if (rotation === 90) {
    Wr2 = Hr; Hr2 = Wr
    x1 = Hr - (y0 + ph); y1 = x0
  } else if (rotation === 270) {
    Wr2 = Hr; Hr2 = Wr
    x1 = y0; y1 = Wr - (x0 + pw)
  } else {
    // 180
    Wr2 = Wr; Hr2 = Hr
    x1 = Wr - (x0 + pw); y1 = Hr - (y0 + ph)
  }

  const sizeW = Wr2 * 100 // % of cell width
  const sizeH = Hr2 * A * 100 // % of cell height
  const posX = Wr2 <= 1 ? 0 : Math.min(1, Math.max(0, x1 / (Wr2 - 1)))
  const posY = Hr2 <= 1 / A ? 0 : Math.min(1, Math.max(0, y1 / (Hr2 - 1 / A)))

  return {
    backgroundImage: `url("${opts.image}")`,
    backgroundSize: `${sizeW}% ${sizeH}%`,
    backgroundPosition: `${posX * 100}% ${posY * 100}%`,
    backgroundRepeat: 'no-repeat',
  }
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
}
