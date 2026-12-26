import type { GameType } from '@/lib/storage'

/**
 * Pure aggregation of raw players / leaderboard entries / progress rows into
 * one record per user, showing *which games* they played per monument.
 *
 * Mixed-history rule (quiz first, then jigsaw, or vice versa): every entry
 * carries its own game_type, so counts are tallied per type and
 * `lastGameType` is the game_type of the entry with the highest
 * attempt_number (latest completed_at breaks ties).
 */

export interface RawPlayer {
  id: string
  display_name: string
  user_role: string
  created_at: string
}

export interface RawEntry {
  id: string
  player_id: string
  display_name: string
  monument_slug: string
  game_type?: string | null
  score: number // cumulative score after this attempt
  correct_count: number
  completion_seconds: number
  attempt_number: number
  voters_card_number: string | null
  completed_at: string
}

export interface RawProgress {
  player_id: string
  monument_slug: string
  hotspot_id: string
}

export interface MonumentPlaySummary {
  monumentSlug: string
  attempts: number
  quizAttempts: number
  jigsawAttempts: number
  /** Most recent game played on this monument ('quiz' | 'jigsaw'). */
  lastGameType: GameType
  /** Cumulative score (what the leaderboard stores on the latest entry). */
  cumulativeScore: number
  /** Best single-attempt score, derived from cumulative increments. */
  bestAttemptScore: number
  /** Latest attempt's correct count (quiz) — jigsaw completions store 10. */
  lastCorrectCount: number
  lastCompletionSeconds: number
  votersCardNumber: string | null
  chaptersExplored: number
  firstPlayedAt: string
  lastPlayedAt: string
}

export interface MonumentOverview {
  slug: string
  name: string
  /** Monument creator's display name once DB-backed monuments exist, else null. */
  createdBy: string | null
  /** Distinct participants who explored at least one chapter. */
  explorers: number
  /** Distinct participants who completed at least one game. */
  completers: number
  quizAttempts: number
  jigsawAttempts: number
  totalAttempts: number
  /** Distinct players who submitted a voter card number. */
  playersWithVin: number
  /** Sum of per-player cumulative scores. */
  totalScore: number
}

/**
 * Platform-wide per-monument rollup for the admin dashboard. Known monument
 * slugs (the current hard-coded registry) are always included, even with
 * zero activity; slugs only present in entries/progress are included too.
 * `createdBy` stays null until organizer-created monuments are DB-backed
 * (see ORGANIZER_CREATOR_PLAN.md) — today every monument is hard-coded.
 */
export function aggregateMonuments(
  knownMonuments: { slug: string; name: string }[],
  entries: RawEntry[],
  progress: RawProgress[],
): MonumentOverview[] {
  const bySlug = new Map<string, MonumentOverview>()
  const ensure = (slug: string, name?: string): MonumentOverview => {
    if (!bySlug.has(slug)) {
      bySlug.set(slug, {
        slug,
        name: name ?? slug,
        createdBy: null,
        explorers: 0,
        completers: 0,
        quizAttempts: 0,
        jigsawAttempts: 0,
        totalAttempts: 0,
        playersWithVin: 0,
        totalScore: 0,
      })
    }
    return bySlug.get(slug)!
  }

  for (const m of knownMonuments) ensure(m.slug, m.name)

  const explorerSets = new Map<string, Set<string>>()
  for (const row of progress) {
    if (!row.hotspot_id || row.hotspot_id === '__access__') continue
    ensure(row.monument_slug)
    if (!explorerSets.has(row.monument_slug)) explorerSets.set(row.monument_slug, new Set())
    explorerSets.get(row.monument_slug)!.add(row.player_id)
  }

  const completerSets = new Map<string, Set<string>>()
  const vinSets = new Map<string, Set<string>>()
  const bestByPlayerMonument = new Map<string, RawEntry>()
  for (const e of entries) {
    const o = ensure(e.monument_slug)
    if (toGameType(e.game_type) === 'jigsaw') o.jigsawAttempts += 1
    else o.quizAttempts += 1
    o.totalAttempts += 1
    if (!completerSets.has(e.monument_slug)) completerSets.set(e.monument_slug, new Set())
    completerSets.get(e.monument_slug)!.add(e.player_id)
    if (e.voters_card_number) {
      if (!vinSets.has(e.monument_slug)) vinSets.set(e.monument_slug, new Set())
      vinSets.get(e.monument_slug)!.add(e.player_id)
    }
    const key = `${e.player_id}|${e.monument_slug}`
    const prev = bestByPlayerMonument.get(key)
    if (!prev || e.attempt_number > prev.attempt_number || (e.attempt_number === prev.attempt_number && e.score > prev.score)) {
      bestByPlayerMonument.set(key, e)
    }
  }

  for (const o of bySlug.values()) {
    o.explorers = explorerSets.get(o.slug)?.size ?? 0
    o.completers = completerSets.get(o.slug)?.size ?? 0
    o.playersWithVin = vinSets.get(o.slug)?.size ?? 0
  }
  for (const e of bestByPlayerMonument.values()) {
    bySlug.get(e.monument_slug)!.totalScore += e.score
  }

  return [...bySlug.values()].sort((a, b) => b.totalAttempts - a.totalAttempts || b.explorers - a.explorers)
}

export interface ParticipantSummary {
  playerId: string
  displayName: string
  userRole: string
  registeredAt: string
  hasPlayed: boolean
  /** Distinct game types this user has ever played, on any monument. */
  gamesPlayed: GameType[]
  quizAttempts: number
  jigsawAttempts: number
  totalAttempts: number
  /** Sum of per-monument cumulative scores. */
  totalScore: number
  lastPlayedAt: string | null
  monuments: MonumentPlaySummary[]
}

function toGameType(value: string | null | undefined): GameType {
  // Entries written before game_type existed (or before the migration ran)
  // were all Option Quiz attempts.
  return value === 'jigsaw' ? 'jigsaw' : 'quiz'
}

export function aggregateParticipants(
  players: RawPlayer[],
  entries: RawEntry[],
  progress: RawProgress[],
): ParticipantSummary[] {
  const chaptersByPlayerMonument = new Map<string, Set<string>>()
  for (const row of progress) {
    if (!row.hotspot_id || row.hotspot_id === '__access__') continue
    const key = `${row.player_id}|${row.monument_slug}`
    if (!chaptersByPlayerMonument.has(key)) chaptersByPlayerMonument.set(key, new Set())
    chaptersByPlayerMonument.get(key)!.add(row.hotspot_id)
  }

  const entriesByPlayer = new Map<string, RawEntry[]>()
  for (const e of entries) {
    if (!entriesByPlayer.has(e.player_id)) entriesByPlayer.set(e.player_id, [])
    entriesByPlayer.get(e.player_id)!.push(e)
  }

  return players.map((player) => {
    const mine = [...(entriesByPlayer.get(player.id) ?? [])].sort(
      (a, b) => a.attempt_number - b.attempt_number || a.completed_at.localeCompare(b.completed_at),
    )

    const byMonument = new Map<string, RawEntry[]>()
    for (const e of mine) {
      if (!byMonument.has(e.monument_slug)) byMonument.set(e.monument_slug, [])
      byMonument.get(e.monument_slug)!.push(e)
    }

    const monuments: MonumentPlaySummary[] = [...byMonument.entries()].map(([slug, list]) => {
      const sorted = [...list].sort(
        (a, b) => a.attempt_number - b.attempt_number || a.completed_at.localeCompare(b.completed_at),
      )
      const last = sorted[sorted.length - 1]

      // Per-attempt scores are the increments of the cumulative column.
      let prevCumulative = 0
      let bestAttemptScore = 0
      for (const e of sorted) {
        bestAttemptScore = Math.max(bestAttemptScore, e.score - prevCumulative)
        prevCumulative = e.score
      }

      const latestVin = [...sorted].reverse().find((e) => e.voters_card_number)?.voters_card_number ?? null

      return {
        monumentSlug: slug,
        attempts: sorted.length,
        quizAttempts: sorted.filter((e) => toGameType(e.game_type) === 'quiz').length,
        jigsawAttempts: sorted.filter((e) => toGameType(e.game_type) === 'jigsaw').length,
        lastGameType: toGameType(last.game_type),
        cumulativeScore: last.score,
        bestAttemptScore,
        lastCorrectCount: last.correct_count,
        lastCompletionSeconds: last.completion_seconds,
        votersCardNumber: latestVin,
        chaptersExplored: chaptersByPlayerMonument.get(`${player.id}|${slug}`)?.size ?? 0,
        firstPlayedAt: sorted[0].completed_at,
        lastPlayedAt: last.completed_at,
      }
    })

    monuments.sort((a, b) => b.lastPlayedAt.localeCompare(a.lastPlayedAt))

    const quizAttempts = mine.filter((e) => toGameType(e.game_type) === 'quiz').length
    const jigsawAttempts = mine.filter((e) => toGameType(e.game_type) === 'jigsaw').length
    const gamesPlayed: GameType[] = [
      ...(quizAttempts > 0 ? (['quiz'] as GameType[]) : []),
      ...(jigsawAttempts > 0 ? (['jigsaw'] as GameType[]) : []),
    ]

    return {
      playerId: player.id,
      displayName: player.display_name,
      userRole: player.user_role,
      registeredAt: player.created_at,
      hasPlayed: mine.length > 0,
      gamesPlayed,
      quizAttempts,
      jigsawAttempts,
      totalAttempts: mine.length,
      totalScore: monuments.reduce((sum, m) => sum + m.cumulativeScore, 0),
      lastPlayedAt: monuments[0]?.lastPlayedAt ?? null,
      monuments,
    }
  })
}
