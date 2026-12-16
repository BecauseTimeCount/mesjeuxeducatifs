// ============================================================
// Le Port aux Radeaux — logique PURE.
// « 3 fois 4 », c'est un radeau de 3 planches de 4 places.
// Programme 2025 : au CP, le sens de « fois » (additions répétées,
// sans le signe ×) ; au CE1, les tables dans les deux sens, le
// radeau qu'on tourne (4 × 3 = 3 × 4) et celui qu'on coupe
// (7 × 6 = 5 × 6 + 2 × 6). Aucun import React/DOM.
// ============================================================

import { pick, randInt } from '@/engine/rng'

export type TierId = 0 | 1 | 2 | 3 | 4
/** Les paliers des tables, réglés par TABLES. */
export type TableTier = 1 | 2 | 3
/** Ce que l'enfant produit : un radeau, un nombre de passagers, un nombre de planches. */
export type Mode = 'build' | 'call' | 'planks'
/** Ce que la bâche cache : rien, tout sauf la première planche, tout. */
export type Cover = 'none' | 'partly' | 'all'

/** Compétence de chaque palier, dans l'ordre (doit refléter games.manifest). */
export const TIER_SKILLS = [
  'ma.cp.mult.fois',
  'ma.ce1.mult.tables-2-5-10',
  'ma.ce1.mult.tables-3-4',
  'ma.ce1.mult.tables-6-9',
  'ma.ce1.mult.facteur-manquant',
] as const

export type TierSkill = (typeof TIER_SKILLS)[number]

export const TIER_COUNT = 5
export const ITEMS_PER_RUN = 8
/** Trois crans partout : 0, 1 et 2. */
export const MAX_TUNER_LEVEL = 2
/** Les tables vont jusqu'à 10 : un radeau n'a jamais plus de 10 planches de 10 places. */
export const MAX_FACTOR = 10

const TIER_MODES: Readonly<Record<TierId, Mode>> = {
  0: 'build',
  1: 'call',
  2: 'call',
  3: 'call',
  4: 'planks',
}

export const TABLES: Readonly<Record<TableTier, readonly number[]>> = {
  1: [2, 5, 10],
  2: [3, 4],
  3: [6, 7, 8, 9],
}
const TABLE_TIERS: readonly TableTier[] = [1, 2, 3]

const COVERS: readonly Cover[] = ['none', 'partly', 'all']

/** Un calcul vu comme un radeau : `rows` planches de `seats` places. */
export interface Raft {
  rows: number
  seats: number
}

export interface ParItem extends Raft {
  tier: TierId
  mode: Mode
  total: number
  cover: Cover
  skill: TierSkill
}

/** Un calcul déjà posé dans la partie, réussi ou non du premier coup. */
export interface Asked extends Raft {
  ok: boolean
}

// ------------------------------------------------------------
// Les calculs de chaque palier
// ------------------------------------------------------------

function range(min: number, max: number): number[] {
  return Array.from({ length: max - min + 1 }, (_, i) => min + i)
}

function rafts(rows: readonly number[], seats: readonly number[]): Raft[] {
  return rows.flatMap((r) => seats.map((s) => ({ rows: r, seats: s })))
}

/** Les 55 calculs des tables, sans distinguer 3 × 8 de 8 × 3 (rows ≤ seats). */
const ALL_FACTS: readonly Raft[] = rafts(range(1, MAX_FACTOR), range(1, MAX_FACTOR)).filter(
  (f) => f.rows <= f.seats,
)

/** Au cran 0, l'autre facteur reste petit : on découvre la table par son début. */
const FIRST_STEPS = 5

/** « Le chantier » (CP, jusqu'à 30 places). Jamais autant de planches que de
 *  places : « 3 fois 3 » ne dit pas si l'enfant a compris qui compte quoi. */
const BUILD_RAFTS: readonly (readonly Raft[])[] = [
  rafts(range(2, 3), range(2, 5)),
  rafts(range(4, 6), range(2, 5)),
  rafts(range(2, 5), range(6, 10)),
].map((list) => list.filter((f) => f.rows !== f.seats && f.rows * f.seats <= 30))

/** Le palier qui apprend ce calcul : 3 × 5 est déjà dans la table de 5. */
export function tierOfFact({ rows, seats }: Raft): TableTier {
  return TABLE_TIERS.find((t) => TABLES[t].includes(rows) || TABLES[t].includes(seats)) ?? 1
}

/** Tous les calculs possibles d'un palier à un cran donné. */
export function poolOf(tier: TierId, level: number): readonly Raft[] {
  if (tier === 0) return BUILD_RAFTS[level]
  // « Le ponton bondé » : une famille de tables par cran, jamais une seule planche.
  if (tier === 4) return rafts(range(2, MAX_FACTOR), TABLES[TABLE_TIERS[level]])
  const other = level === 0 ? FIRST_STEPS : MAX_FACTOR
  return ALL_FACTS.filter(
    ({ rows, seats }) =>
      (TABLES[tier].includes(rows) && seats <= other) ||
      (TABLES[tier].includes(seats) && rows <= other) ||
      // 1 × 1 n'est dans aucune table apprise : il ouvre le premier palier.
      (tier === 1 && seats === 1),
  )
}

/** La même question ? « 3 fois 4 » et « 4 fois 3 » sont un seul calcul dans les
 *  tables, mais deux radeaux au chantier et deux problèmes au ponton bondé. */
function asksSame(mode: Mode, a: Raft, b: Raft): boolean {
  return mode === 'call' ? flagKey(a) === flagKey(b) : a.rows === b.rows && a.seats === b.seats
}

/** Après un calcul raté, trois autres passent avant qu'il revienne. */
const RETURN_AFTER = 3

function dueAgain(mode: Mode, history: readonly Asked[]): Asked | undefined {
  return history.find(
    (h, i) =>
      !h.ok &&
      i + RETURN_AFTER < history.length &&
      !history.slice(i + 1).some((later) => asksSame(mode, later, h)),
  )
}

/**
 * Le calcul suivant de la partie, par ordre de priorité :
 * 1. celui qu'on a raté trois calculs plus tôt (tables : radeau retourné) ;
 * 2. tables : un calcul dont le fanion n'est pas encore hissé ;
 * 3. tables : un calcul que ce palier est le premier à apprendre, sauf ×1 ;
 * 4. n'importe quel calcul du palier pas encore posé dans la partie.
 */
export function generateItem(
  tier: TierId,
  level: number,
  flags: readonly string[],
  history: readonly Asked[],
): ParItem {
  const lvl = Math.min(Math.max(level, 0), MAX_TUNER_LEVEL)
  const mode = TIER_MODES[tier]
  const due = dueAgain(mode, history)
  if (due) return makeItem(tier, lvl, mode === 'call' ? turn(due) : due)

  const pool = poolOf(tier, lvl)
  const fresh = pool.filter((f) => !history.some((h) => asksSame(mode, h, f)))
  const unflagged = mode === 'build' ? [] : fresh.filter((f) => !flags.includes(flagKey(f)))
  const core = mode === 'call' ? fresh.filter((f) => f.rows > 1 && tierOfFact(f) === tier) : []
  const last = history[history.length - 1]
  const notLast = pool.filter((f) => !last || !asksSame(mode, last, f))
  const found = pick([unflagged, core, fresh, notLast].find((c) => c.length > 0) ?? pool)
  return makeItem(tier, lvl, mode === 'call' && randInt(0, 1) === 1 ? turn(found) : found)
}

function makeItem(tier: TierId, level: number, { rows, seats }: Raft): ParItem {
  return {
    tier,
    mode: TIER_MODES[tier],
    rows,
    seats,
    total: rows * seats,
    cover: tier === 0 ? 'none' : COVERS[level],
    skill: TIER_SKILLS[tier],
  }
}

// ------------------------------------------------------------
// Le radeau : le tourner, le couper, le compter
// ------------------------------------------------------------

/** 4 planches de 5 places deviennent 5 planches de 4 : autant de places. */
export function turn<R extends Raft>(raft: R): R {
  return { ...raft, rows: raft.seats, seats: raft.rows }
}

/** On coupe toujours après cinq planches : la table de 5 est connue tôt. */
export const CUT_AT = 5

/** 7 planches → [5, 2] ; null quand il n'y a rien à couper. */
export function cut({ rows }: Raft): readonly [number, number] | null {
  return rows > CUT_AT ? [CUT_AT, rows - CUT_AT] : null
}

/** Le comptage planche par planche : « quatre, huit, douze ». */
export function runningTotals({ rows, seats }: Raft): number[] {
  return range(1, rows).map((r) => r * seats)
}

const PLANK_CHOICES = 4

/** « Le chantier » : la bonne planche, celle du radeau retourné et leurs voisines. */
export function plankSizes({ rows, seats }: Raft): number[] {
  const sizes = new Set([seats, rows])
  for (let gap = 1; sizes.size < PLANK_CHOICES; gap++) {
    for (const n of [seats + gap, seats - gap, rows + gap, rows - gap]) {
      if (sizes.size < PLANK_CHOICES && n >= 2 && n <= MAX_FACTOR) sizes.add(n)
    }
  }
  return [...sizes].sort((a, b) => a - b)
}

// ------------------------------------------------------------
// Validation
// ------------------------------------------------------------

export type BuildVerdict =
  | 'right'
  /** « 3 fois 4 » construit avec 4 planches de 3 : juste, il suffit de le tourner */
  | 'turned'
  /** des planches différentes, même si le compte de places est bon */
  | 'uneven'
  /** la bonne planche, mais pas le bon nombre de fois */
  | 'planks'
  /** pas la bonne planche */
  | 'seats'

export function judgeRaft(order: Raft, planks: readonly number[]): BuildVerdict {
  const [size] = planks
  if (planks.some((p) => p !== size)) return 'uneven'
  if (size === order.seats) return planks.length === order.rows ? 'right' : 'planks'
  return size === order.rows && planks.length === order.seats ? 'turned' : 'seats'
}

/** L'erreur se voit : des places restent vides, ou des passagers restent à quai. */
export type BoardingVerdict = 'right' | 'empty-seats' | 'left-behind'

export function judgeBoarding(passengers: number, places: number): BoardingVerdict {
  if (passengers === places) return 'right'
  return passengers < places ? 'empty-seats' : 'left-behind'
}

// ------------------------------------------------------------
// Les fanions : un par calcul réussi du premier coup
// ------------------------------------------------------------

/** « 3x8 » pour 3 × 8 comme pour 8 × 3. */
export function flagKey({ rows, seats }: Raft): string {
  return `${Math.min(rows, seats)}x${Math.max(rows, seats)}`
}

export function hoist(flags: readonly string[], raft: Raft): string[] {
  const key = flagKey(raft)
  return flags.includes(key) ? [...flags] : [...flags, key]
}

/** Cases hissées sur les 100 du tableau : 3 × 8 en remplit deux, 4 × 4 une seule. */
export function countFlags(flags: readonly string[]): number {
  return ALL_FACTS.filter((f) => flags.includes(flagKey(f))).reduce(
    (n, f) => n + (f.rows === f.seats ? 1 : 2),
    0,
  )
}

export const FLAG_CELLS = MAX_FACTOR * MAX_FACTOR

// ------------------------------------------------------------
// Étoiles et progression
// ------------------------------------------------------------

/** Étoiles d'une partie : seuls les PREMIERS essais comptent. */
export function starsFor(firstTryCorrect: number, total: number): 1 | 2 | 3 {
  const ratio = total > 0 ? firstTryCorrect / total : 0
  if (ratio >= 0.9) return 3
  if (ratio >= 0.7) return 2
  return 1
}

export interface ParProgress {
  bestStars: Record<number, 0 | 1 | 2 | 3>
  unlockedTier: number
  runs: number
  flags: string[]
}

export const FRESH_PROGRESS: ParProgress = { bestStars: {}, unlockedTier: 0, runs: 0, flags: [] }

/** Applique le résultat d'une partie : meilleur score + déblocage à 2 étoiles. */
export function applyRun(p: ParProgress, tier: TierId, stars: 1 | 2 | 3): ParProgress {
  const best = Math.max(p.bestStars[tier] ?? 0, stars) as 0 | 1 | 2 | 3
  const unlockedTier =
    stars >= 2 ? Math.max(p.unlockedTier, Math.min(tier + 1, TIER_COUNT - 1)) : p.unlockedTier
  return {
    ...p,
    bestStars: { ...p.bestStars, [tier]: best },
    unlockedTier,
    runs: p.runs + 1,
  }
}
