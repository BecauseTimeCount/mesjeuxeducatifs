// ============================================================
// Calcul Aventure — logique PURE.
// Génération procédurale des calculs + validation de la réponse
// tapée au NumPad. Aucun import React/DOM. Prouvé par
// logic.test.ts : jamais de résultat négatif, T2 franchit
// toujours la dizaine, mapping de compétence exact à T3.
// T4 et T5 (nombres jusqu'à 100) : familles de calcul, plateau de
// boîtes de dix et explications en bas du fichier.
// ============================================================

import { pick, randInt } from '@/engine/rng'

export type TierId = 0 | 1 | 2 | 3 | 4 | 5
/** Les paliers « jusqu'à 20 », réglés par TIER_SPECS. */
export type SmallTier = 0 | 1 | 2 | 3
/** Les paliers « jusqu'à 100 », réglés par LEVEL_PLANS. */
export type HundredTier = 4 | 5
export type Op = 'add' | 'sub'
/** Comment l'enfant calcule : il déplace les objets, il les regarde, ou de tête. */
export type Mode = 'move' | 'look' | 'mental'

/** Compétences travaillées, dans l'ordre des paliers (doit refléter games.manifest). */
export const TIER_SKILLS = [
  'ma.cp.add10',
  'ma.cp.sous10',
  'ma.cp.add20',
  'ma.cp.sous20',
  'ma.cp.calc.ajouter-unites',
  'ma.cp.calc.casser-dizaine',
  'ma.ce1.calc.enlever-unites',
  'ma.cp.calc.dizaines',
  'ma.cp.calc.deux-nombres',
] as const

export type TierSkill = (typeof TIER_SKILLS)[number]

export const TIER_COUNT = 6
export const ITEMS_PER_RUN = 8
/** T0 à T3 n'ont que 2 crans : 0 = plage resserrée, 1 = plage pleine. */
export const MAX_TUNER_LEVEL = 1

export interface CavItem {
  tier: TierId
  op: Op
  /** Opérande gauche : 1er groupe d'objets (add) ou panier de départ (sub). */
  a: number
  /** Opérande droite : 2e groupe d'objets (add) ou nombre chipé (sub). */
  b: number
  /** Le résultat exact à taper au NumPad. */
  answer: number
  /** « Grand nombre » du calcul : la somme (add) ou le diminuende (sub).
   *  Sert à l'anti-répétition (`avoid`) et au mapping de compétence. */
  main: number
  /** Compétence enregistrée à la résolution de l'item. */
  skill: TierSkill
  mode: Mode
  /** T4 et T5 seulement. */
  family?: Family
}

export interface TierSpec {
  /** [min, max] du « grand nombre » par niveau de Tuner (index = niveau). */
  mainRanges: ReadonlyArray<readonly [number, number]>
}

export const TIER_SPECS: Readonly<Record<SmallTier, TierSpec>> = {
  // T0 « Les paniers » : additions ≤ 10 (niveau 0 : sommes ≤ 6)
  0: { mainRanges: [[3, 6], [4, 10]] },
  // T1 « Le singe chapardeur » : soustractions ≤ 10
  1: { mainRanges: [[3, 6], [4, 10]] },
  // T2 « La boîte de dix » : a + b entre 11 et 20, passage de la dizaine
  2: { mainRanges: [[11, 14], [11, 20]] },
  // T3 « Le calcul de tête » : mixte add/sous ≤ 20 (niveau 0 : ≤ 14)
  3: { mainRanges: [[3, 14], [3, 20]] },
}

// ------------------------------------------------------------
// Helpers internes
// ------------------------------------------------------------

/** Dernier cran du Tuner pour un palier. */
export function maxLevel(tier: TierId): number {
  return isHundredTier(tier) ? LEVEL_PLANS[tier].length - 1 : MAX_TUNER_LEVEL
}

function clampLevel(tier: TierId, level: number): number {
  return Math.max(0, Math.min(maxLevel(tier), Math.floor(level)))
}

function rangeValues(lo: number, hi: number): number[] {
  const out: number[] = []
  for (let v = lo; v <= hi; v++) out.push(v)
  return out
}

/** Tire dans candidates en évitant `avoid` quand une alternative existe. */
function pickAvoiding(candidates: readonly number[], avoid?: number): number {
  const filtered = avoid === undefined ? candidates : candidates.filter((v) => v !== avoid)
  return pick(filtered.length > 0 ? filtered : candidates)
}

/** Décompose une somme ≥ 11 en a + b avec a, b ∈ [1..10] : passage de dix garanti. */
function splitCrossingTen(sum: number): [number, number] {
  const a = randInt(Math.max(1, sum - 10), Math.min(10, sum - 1))
  return [a, sum - a]
}

// ------------------------------------------------------------
// Génération d'items
// ------------------------------------------------------------

/**
 * Génère un calcul résoluble pour un palier et un niveau de Tuner.
 * `avoid` évite de reproposer le même calcul deux fois de suite
 * (on évite le « grand nombre » de l'item précédent : item.main).
 * Invariants : a ≥ 1, b ≥ 1, answer ≥ 1 (jamais de résultat négatif),
 * en soustraction le diminuende est TOUJOURS > au soustracteur.
 * `lastFamily` (T4 et T5) : on change de famille de calcul à chaque fois
 * que le cran en propose plusieurs.
 */
export function generateItem(
  tier: TierId,
  level: number,
  avoid?: number,
  lastFamily?: Family,
): CavItem {
  const lvl = clampLevel(tier, level)
  if (isHundredTier(tier)) return generateHundred(tier, lvl, avoid, lastFamily)
  const [lo, hi] = TIER_SPECS[tier].mainRanges[lvl]
  const main = pickAvoiding(rangeValues(lo, hi), avoid)

  if (tier === 0) {
    // Additions ≤ 10, CONCRET : deux groupes d'objets à mettre au panier.
    const a = randInt(1, main - 1)
    return { tier, op: 'add', a, b: main - a, answer: main, main, skill: 'ma.cp.add10', mode: 'move' }
  }

  if (tier === 1) {
    // Soustractions ≤ 10 : le panier démarre plein, le singe en chipe b.
    const b = randInt(1, main - 1)
    return { tier, op: 'sub', a: main, b, answer: main - b, main, skill: 'ma.cp.sous10', mode: 'move' }
  }

  if (tier === 2) {
    // Additions 11..20, IMAGÉ : a, b ≤ 10 et a + b ≥ 11 → la boîte de dix
    // se scelle TOUJOURS en cours de remplissage.
    const [a, b] = splitCrossingTen(main)
    return { tier, op: 'add', a, b, answer: main, main, skill: 'ma.cp.add20', mode: 'move' }
  }

  // T3, ABSTRAIT : mixte additions/soustractions ≤ 20, calcul de tête.
  const op = pick<Op>(['add', 'sub'])
  if (op === 'add') {
    // Opérandes ≤ 10 (mêmes familles de calcul que T0/T2).
    const a = main <= 10 ? randInt(1, main - 1) : splitCrossingTen(main)[0]
    const b = main - a
    const skill = main > 10 ? 'ma.cp.add20' : 'ma.cp.add10'
    return { tier, op, a, b, answer: main, main, skill, mode: 'mental' }
  }
  // Soustracteur ≤ 9 (pratique CP : 13 − 5, pas 17 − 14).
  const b = randInt(1, Math.min(9, main - 1))
  return {
    tier,
    op,
    a: main,
    b,
    answer: main - b,
    main,
    skill: main > 10 ? 'ma.cp.sous20' : 'ma.cp.sous10',
    mode: 'mental',
  }
}

// ------------------------------------------------------------
// Manipulation & validation
// ------------------------------------------------------------

/** T0 à T2 : nombre d'objets à déplacer avant que le NumPad ne s'active.
 *  T4 et T5 ont leur propre plateau (startBoard, tapBoard, isBoardDone). */
export function neededPlacements(item: CavItem): number {
  if (item.tier >= 3) return 0
  return item.op === 'add' ? item.a + item.b : item.b
}

/** La réponse tapée au NumPad est-elle exacte ? ('07' compte comme 7). */
export function checkAnswer(item: CavItem, value: string): boolean {
  if (!/^\d+$/.test(value)) return false
  return Number.parseInt(value, 10) === item.answer
}

// ------------------------------------------------------------
// Score & progression
// ------------------------------------------------------------

/** Étoiles d'une partie : seuls les PREMIERS essais comptent. */
export function starsFor(firstTryCorrect: number, total: number): 1 | 2 | 3 {
  const ratio = total > 0 ? firstTryCorrect / total : 0
  if (ratio >= 0.9) return 3
  if (ratio >= 0.7) return 2
  return 1
}

export interface CavProgress {
  bestStars: Record<number, 0 | 1 | 2 | 3>
  unlockedTier: number
  runs: number
}

export const FRESH_PROGRESS: CavProgress = { bestStars: {}, unlockedTier: 0, runs: 0 }

/** Applique le résultat d'une partie : meilleur score + déblocage à 2 étoiles. */
export function applyRun(p: CavProgress, tier: TierId, stars: 1 | 2 | 3): CavProgress {
  const best = Math.max(p.bestStars[tier] ?? 0, stars) as 0 | 1 | 2 | 3
  const unlockedTier =
    stars >= 2 ? Math.max(p.unlockedTier, Math.min(tier + 1, TIER_COUNT - 1)) : p.unlockedTier
  return {
    bestStars: { ...p.bestStars, [tier]: best },
    unlockedTier,
    runs: p.runs + 1,
  }
}

// ------------------------------------------------------------
// T4 « Le saut de dizaine » et T5 « Dizaines et unités »
// Procédures du programme 2025 (CP, sauf « enlever en passant la
// dizaine », au CE1) : compléter la boîte de dix, casser une boîte,
// dizaines avec dizaines et unités avec unités.
// ------------------------------------------------------------

export type Family =
  /** 47 + 8 : la boîte de dix se remplit et on continue */
  | 'bridge-up'
  /** 50 − 6 : il faut ouvrir (« casser ») une boîte */
  | 'break-ten'
  /** 52 − 7 : on redescend à la dizaine, puis on ouvre une boîte */
  | 'bridge-down'
  /** 32 + 4 ou 58 − 5 : seules les unités bougent */
  | 'units'
  /** 47 + 20 ou 76 − 30 : seules les dizaines bougent */
  | 'tens'
  /** 47 + 28 */
  | 'two-numbers'

/** Le plus grand nombre tapable au NumPad de ce jeu. */
export const HUNDRED_MAX = 99

/**
 * La famille d'un calcul, ou null quand il n'entraîne rien d'utile ici
 * (47 + 3 ou 52 − 2 tombent pile, 40 + 8 se lit sans calculer). On n'ajoute
 * ni n'enlève 9 : le programme lui réserve une autre procédure (+ 10 − 1).
 */
export function familyOf(op: Op, a: number, b: number): Family | null {
  const units = a % 10
  if (a < 11 || a > HUNDRED_MAX) return null
  if (op === 'add') {
    if (a + b > HUNDRED_MAX || units === 0) return null
    if (b >= 10) return b % 10 === 0 ? 'tens' : 'two-numbers'
    if (b < 2 || b > 8 || units + b === 10) return null
    return units + b > 10 ? 'bridge-up' : 'units'
  }
  if (b >= 10) return b % 10 === 0 && units > 0 && a - b >= 10 ? 'tens' : null
  if (b < 2) return null
  if (units === 0) return 'break-ten'
  if (b > 8 || a - b < 10 || units === b) return null
  return units < b ? 'bridge-down' : 'units'
}

const FAMILY_SKILLS: Readonly<Record<Family, Readonly<Record<Op, TierSkill>>>> = {
  'bridge-up': { add: 'ma.cp.calc.ajouter-unites', sub: 'ma.cp.calc.ajouter-unites' },
  'break-ten': { add: 'ma.cp.calc.casser-dizaine', sub: 'ma.cp.calc.casser-dizaine' },
  'bridge-down': { add: 'ma.ce1.calc.enlever-unites', sub: 'ma.ce1.calc.enlever-unites' },
  units: { add: 'ma.cp.calc.ajouter-unites', sub: 'ma.ce1.calc.enlever-unites' },
  tens: { add: 'ma.cp.calc.dizaines', sub: 'ma.cp.calc.dizaines' },
  'two-numbers': { add: 'ma.cp.calc.deux-nombres', sub: 'ma.cp.calc.deux-nombres' },
}

export interface LevelPlan {
  /** Plus grand nombre du calcul à ce cran. */
  max: number
  drills: ReadonlyArray<{ family: Family; mode: Mode }>
}

/** Chaque famille se découvre en déplaçant, puis en regardant, puis de tête. */
export const LEVEL_PLANS: Readonly<Record<HundredTier, readonly LevelPlan[]>> = {
  4: [
    {
      max: 59,
      drills: [
        { family: 'bridge-up', mode: 'move' },
        { family: 'break-ten', mode: 'move' },
      ],
    },
    {
      max: 79,
      drills: [
        { family: 'bridge-up', mode: 'look' },
        { family: 'break-ten', mode: 'look' },
        { family: 'bridge-down', mode: 'move' },
      ],
    },
    {
      max: HUNDRED_MAX,
      drills: [
        { family: 'bridge-up', mode: 'mental' },
        { family: 'break-ten', mode: 'mental' },
        { family: 'bridge-down', mode: 'look' },
        { family: 'units', mode: 'mental' },
      ],
    },
    {
      max: HUNDRED_MAX,
      drills: [
        { family: 'bridge-up', mode: 'mental' },
        { family: 'break-ten', mode: 'mental' },
        { family: 'bridge-down', mode: 'mental' },
        { family: 'units', mode: 'mental' },
      ],
    },
  ],
  5: [
    { max: 79, drills: [{ family: 'tens', mode: 'move' }] },
    {
      max: 79,
      drills: [
        { family: 'two-numbers', mode: 'move' },
        { family: 'tens', mode: 'mental' },
      ],
    },
    {
      max: HUNDRED_MAX,
      drills: [
        { family: 'two-numbers', mode: 'look' },
        { family: 'tens', mode: 'mental' },
      ],
    },
    {
      max: HUNDRED_MAX,
      drills: [
        { family: 'two-numbers', mode: 'mental' },
        { family: 'tens', mode: 'mental' },
      ],
    },
  ],
}

export function isHundredTier(tier: TierId): tier is HundredTier {
  return tier >= 4
}

export interface Sum {
  op: Op
  a: number
  b: number
}

/** Tous les calculs d'une famille dont aucun nombre ne dépasse `max`. */
export function sumsOf(family: Family, max: number): Sum[] {
  const out: Sum[] = []
  for (const op of ['add', 'sub'] as const) {
    for (let a = 11; a <= max; a++) {
      for (let b = 2; b < HUNDRED_MAX; b++) {
        if (op === 'add' && a + b > max) break
        if (familyOf(op, a, b) === family) out.push({ op, a, b })
      }
    }
  }
  return out
}

/** Le « grand nombre » d'un calcul : la somme, ou le nombre de départ. */
function mainOf({ op, a, b }: Sum): number {
  return op === 'add' ? a + b : a
}

function generateHundred(
  tier: HundredTier,
  level: number,
  avoid?: number,
  lastFamily?: Family,
): CavItem {
  const { max, drills } = LEVEL_PLANS[tier][level]
  const others = drills.filter((d) => d.family !== lastFamily)
  const { family, mode } = pick(others.length > 0 ? others : drills)
  const { op, a, b } = pick(sumsOf(family, max).filter((s) => mainOf(s) !== avoid))
  return {
    tier,
    op,
    a,
    b,
    answer: op === 'add' ? a + b : a - b,
    main: mainOf({ op, a, b }),
    skill: FAMILY_SKILLS[family][op],
    mode,
    family,
  }
}

// ---------- Le plateau : boîtes de dix et objets seuls ----------

export interface Board {
  /** Dans le panier : boîtes fermées et objets hors boîte. */
  boxes: number
  units: number
  /** Encore à ajouter (add) ou encore dû au singe (sub). */
  moreBoxes: number
  moreUnits: number
}

export type Piece = 'box' | 'unit'
/** sealed : dix objets viennent de faire une boîte ; opened : l'inverse. */
export type BoardEvent = 'moved' | 'sealed' | 'opened'

export function startBoard({ a, b }: Sum): Board {
  return {
    boxes: Math.floor(a / 10),
    units: a % 10,
    moreBoxes: Math.floor(b / 10),
    moreUnits: b % 10,
  }
}

export function isBoardDone(board: Board): boolean {
  return board.moreBoxes === 0 && board.moreUnits === 0
}

/** Un appui sur une pièce : le nouveau plateau, ou null si elle ne bouge pas. */
export function tapBoard(op: Op, board: Board, piece: Piece): { board: Board; event: BoardEvent } | null {
  const { boxes, units, moreBoxes, moreUnits } = board
  if (op === 'add') {
    if (piece === 'box') {
      if (moreBoxes === 0) return null
      return { board: { ...board, boxes: boxes + 1, moreBoxes: moreBoxes - 1 }, event: 'moved' }
    }
    if (moreUnits === 0) return null
    const rest = { ...board, moreUnits: moreUnits - 1 }
    if (units + 1 === 10) return { board: { ...rest, boxes: boxes + 1, units: 0 }, event: 'sealed' }
    return { board: { ...rest, units: units + 1 }, event: 'moved' }
  }
  if (piece === 'unit') {
    if (moreUnits === 0 || units === 0) return null
    return { board: { ...board, units: units - 1, moreUnits: moreUnits - 1 }, event: 'moved' }
  }
  // Une boîte se donne entière tant que le singe attend des boîtes ; sinon
  // elle s'ouvre, mais seulement si les objets seuls ne suffisent pas.
  if (moreBoxes > 0) {
    return { board: { ...board, boxes: boxes - 1, moreBoxes: moreBoxes - 1 }, event: 'moved' }
  }
  if (moreUnits > units) return { board: { ...board, boxes: boxes - 1, units: units + 10 }, event: 'opened' }
  return null
}

// ---------- L'explication d'une erreur, étape par étape ----------

/** Ce que montre une image de l'explication. Rien ne se perd : le total des
 *  objets montrés (allumés, pâles, barrés) reste le « grand nombre ». */
export interface Frame {
  boxes: number
  units: number
  /** Pâles : pas encore dans le calcul de l'étape. */
  dimBoxes: number
  dimUnits: number
  /** Barrés : partis avec le singe. */
  goneBoxes: number
  goneUnits: number
}

/** La phrase d'amorce d'une étape : remplir la boîte, l'ouvrir, les boîtes, les objets seuls. */
export type Lead = 'fill' | 'open' | 'boxes' | 'units'

/** Une étape = UNE égalité. Le programme proscrit « 47 + 3 = 50 + 5 = 55 ». */
export interface Step extends Sum {
  lead?: Lead
  total: number
  before: Frame
  after: Frame
}

function frame(shown: Partial<Frame>): Frame {
  return { boxes: 0, units: 0, dimBoxes: 0, dimUnits: 0, goneBoxes: 0, goneUnits: 0, ...shown }
}

function step(sum: Sum, before: Partial<Frame>, after: Partial<Frame>, lead?: Lead): Step {
  const { op, a, b } = sum
  return { op, a, b, total: op === 'add' ? a + b : a - b, before: frame(before), after: frame(after), lead }
}

/** Les étapes de la procédure enseignée à l'école pour ce calcul. */
export function explain({ op, a, b }: Sum): Step[] {
  const boxes = Math.floor(a / 10)
  const units = a % 10
  const tens = boxes * 10
  switch (familyOf(op, a, b)) {
    case 'bridge-up': {
      const fill = 10 - units
      const rest = b - fill
      const full = { boxes: boxes + 1, dimUnits: rest }
      return [
        step({ op, a, b: fill }, { boxes, units, dimUnits: b }, full, 'fill'),
        step({ op, a: tens + 10, b: rest }, full, { boxes: boxes + 1, units: rest }),
      ]
    }
    case 'break-ten': {
      const left = 10 - b
      const end = { boxes: boxes - 1, units: left, goneUnits: b }
      return [
        step(
          { op, a: 10, b },
          { dimBoxes: boxes - 1, units: 10 },
          { dimBoxes: boxes - 1, units: left, goneUnits: b },
          'open',
        ),
        step({ op: 'add', a: tens - 10, b: left }, end, end),
      ]
    }
    case 'bridge-down': {
      const rest = b - units
      return [
        step({ op, a, b: units }, { boxes, units }, { boxes, goneUnits: units }),
        step(
          { op, a: tens, b: rest },
          { boxes: boxes - 1, units: 10, goneUnits: units },
          { boxes: boxes - 1, units: 10 - rest, goneUnits: b },
          'open',
        ),
      ]
    }
    case 'units': {
      const left = op === 'add' ? units + b : units - b
      const goneUnits = op === 'add' ? 0 : b
      const end = { boxes, units: left, goneUnits }
      return [
        step(
          { op, a: units, b },
          { dimBoxes: boxes, units, dimUnits: op === 'add' ? b : 0 },
          { dimBoxes: boxes, units: left, goneUnits },
          'units',
        ),
        step({ op: 'add', a: tens, b: left }, end, end),
      ]
    }
    case 'tens': {
      const moved = b / 10
      const left = op === 'add' ? boxes + moved : boxes - moved
      const goneBoxes = op === 'add' ? 0 : moved
      const end = { boxes: left, units, goneBoxes }
      return [
        step(
          { op, a: tens, b },
          { boxes, dimBoxes: op === 'add' ? moved : 0, dimUnits: units },
          { boxes: left, goneBoxes, dimUnits: units },
          'boxes',
        ),
        step({ op: 'add', a: left * 10, b: units }, end, end),
      ]
    }
    case 'two-numbers': {
      const moreBoxes = Math.floor(b / 10)
      const moreUnits = b % 10
      const allBoxes = boxes + moreBoxes
      const allUnits = units + moreUnits
      const sealed = allUnits >= 10 ? 1 : 0
      return [
        step(
          { op, a: tens, b: moreBoxes * 10 },
          { boxes, dimBoxes: moreBoxes, dimUnits: allUnits },
          { boxes: allBoxes, dimUnits: allUnits },
          'boxes',
        ),
        step(
          { op, a: units, b: moreUnits },
          { dimBoxes: allBoxes, units, dimUnits: moreUnits },
          { dimBoxes: allBoxes, units: allUnits },
          'units',
        ),
        step(
          { op, a: allBoxes * 10, b: allUnits },
          { boxes: allBoxes, units: allUnits },
          { boxes: allBoxes + sealed, units: allUnits - sealed * 10 },
        ),
      ]
    }
    case null:
      return []
  }
}
