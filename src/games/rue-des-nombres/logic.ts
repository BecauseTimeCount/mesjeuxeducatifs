// ============================================================
// La Rue des Nombres — logique PURE.
// Écrire en lettres les nombres de un à dix. Programme 2025 : à la
// fin du CP, l'élève écrit en lettres les nombres jusqu'à cinquante.
// Un mot se lit en « morceaux » (d-eu-x) ; un morceau sans son est
// une lettre fantôme : on l'écrit, on ne l'entend pas.
// Pour aller plus loin que dix : ajouter des mots à WORDS.
// Aucun import React/DOM.
// ============================================================

import { shuffle } from '@/engine/rng'

export type TierId = 0 | 1 | 2
/** Ce que l'enfant produit : l'ordre des morceaux, les lettres qui manquent, le mot entier. */
export type Mode = 'pieces' | 'gaps' | 'write'

/** Compétence de chaque palier, dans l'ordre (doit refléter games.manifest). */
export const TIER_SKILLS = [
  'ma.cp.num.lettres10.morceaux',
  'ma.cp.num.lettres10.pieges',
  'ma.cp.num.lettres10.ecrire',
] as const

export type TierSkill = (typeof TIER_SKILLS)[number]

export const TIER_COUNT = 3
/** Trois crans partout : 0, 1 et 2. */
export const MAX_TUNER_LEVEL = 2
/** Maisons ratées qu'on revient allumer en fin de partie. */
export const MAX_REVIEWS = 3
/** Nombre de touches proposées pour les lettres qui manquent. */
export const GAP_KEYS = 6
/** Longueur maximale tapée quand le nombre de lettres n'est pas montré. */
export const MAX_TYPED = 8

const MODES: Readonly<Record<TierId, Mode>> = { 0: 'pieces', 1: 'gaps', 2: 'write' }

export interface Piece {
  text: string
  /** Clip qui dit le son du morceau DANS CE MOT ; null = lettre fantôme. */
  sound: string | null
}

export interface NumberWord {
  n: number
  pieces: readonly Piece[]
  /** Lettres à faire chercher en premier (positions dans le mot), la plus piégeuse d'abord. */
  tricky: readonly number[]
  /** Morceaux tentants mais pas dans le mot. */
  lurePieces: readonly string[]
  /** Lettres tentantes : même son, ou lettre voisine. */
  lureLetters: readonly string[]
  /** Écritures qui se PRONONCENT comme le mot : l'oreille a bien travaillé. */
  sounds: RegExp
  /** Le secret du mot, tel qu'il s'affiche. */
  secret: string
}

function piece(text: string, sound: string | null): Piece {
  return { text, sound }
}

const GHOST = null

export const WORDS: readonly NumberWord[] = [
  {
    n: 1,
    pieces: [piece('un', 'nombre.1')],
    tricky: [1, 0],
    lurePieces: ['in', 'on'],
    lureLetters: ['m', 'i', 'o', 'e', 'a'],
    sounds: /^h?(un|in|ein|ain)$/,
    secret: 'u et n ensemble font « un ».',
  },
  {
    n: 2,
    pieces: [piece('d', 'mae.touche.d'), piece('eu', 'mae.touche.eu'), piece('x', GHOST)],
    tricky: [3, 1, 2],
    lurePieces: ['s', 'e'],
    lureLetters: ['s', 't', 'o', 'a', 'i'],
    sounds: /^deu[stx]?$/,
    secret: 'À la fin, le x est un fantôme.',
  },
  {
    n: 3,
    pieces: [
      piece('t', 'mae.touche.t'),
      piece('r', 'mae.touche.r'),
      piece('oi', 'mae.touche.oi'),
      piece('s', GHOST),
    ],
    tricky: [4, 2, 3],
    lurePieces: ['x', 'ou'],
    lureLetters: ['x', 'a', 'e', 'c', 'u'],
    sounds: /^tr(oi|oa|wa)[stx]?$/,
    secret: 'À la fin, le s est un fantôme.',
  },
  {
    n: 4,
    pieces: [
      piece('qu', 'mae.touche.c'),
      piece('a', 'mae.touche.a'),
      piece('t', 'mae.touche.t'),
      piece('r', 'mae.touche.r'),
      piece('e', 'mae.touche.e'),
    ],
    tricky: [0, 1, 5],
    lurePieces: ['k', 'c'],
    lureLetters: ['c', 'k', 'i', 'o', 's'],
    sounds: /^(k|c|qu?)att?re?$/,
    secret: 'Il commence par qu, et il finit par un e.',
  },
  {
    n: 5,
    pieces: [piece('c', 'mae.touche.s'), piece('in', 'mae.touche.in'), piece('q', 'mae.touche.c')],
    tricky: [3, 0, 1],
    lurePieces: ['s', 'k'],
    lureLetters: ['k', 's', 'm', 'e', 'a'],
    sounds: /^(s|c)(in|ain|ein|un)(k|c|qu?|que)$/,
    secret: 'Il commence par un c, et il finit par un q tout seul.',
  },
  {
    n: 6,
    pieces: [piece('s', 'mae.touche.s'), piece('i', 'mae.touche.i'), piece('x', 'mae.touche.s')],
    tricky: [2, 0, 1],
    lurePieces: ['c', 'z'],
    lureLetters: ['s', 'z', 'c', 'e', 'a', 'o'],
    sounds: /^(s|c)i(s|ss|sse|ce|x)$/,
    secret: 'À la fin, le x fait le bruit du s.',
  },
  {
    n: 7,
    pieces: [
      piece('s', 'mae.touche.s'),
      piece('e', 'mae.touche.ai'),
      piece('p', GHOST),
      piece('t', 'mae.touche.t'),
    ],
    tricky: [2, 3, 1],
    lurePieces: ['f', 'b'],
    lureLetters: ['b', 'd', 'a', 'f', 'c'],
    sounds: /^(s|c)(e|è|ai)p?tt?e?$/,
    secret: 'Au milieu, le p est un fantôme.',
  },
  {
    n: 8,
    pieces: [
      piece('h', GHOST),
      piece('u', 'mae.touche.u'),
      piece('i', 'mae.touche.i'),
      piece('t', 'mae.touche.t'),
    ],
    tricky: [0, 3, 1],
    lurePieces: ['o', 'e'],
    lureLetters: ['o', 'd', 'a', 'e', 'n'],
    sounds: /^h?uitt?e?$/,
    secret: 'Au début, le h est un fantôme.',
  },
  {
    n: 9,
    pieces: [piece('n', 'mae.touche.n'), piece('eu', 'mae.touche.eu'), piece('f', 'mae.touche.f')],
    tricky: [3, 1, 2],
    lurePieces: ['v', 'e'],
    lureLetters: ['v', 'o', 'a', 's', 'i'],
    sounds: /^neuff?e?$/,
    secret: 'e et u se donnent la main, et on entend bien le f.',
  },
  {
    n: 10,
    pieces: [piece('d', 'mae.touche.d'), piece('i', 'mae.touche.i'), piece('x', 'mae.touche.s')],
    tricky: [2, 0, 1],
    lurePieces: ['s', 't'],
    lureLetters: ['s', 'z', 't', 'e', 'a'],
    sounds: /^di(s|ss|sse|ce|x)$/,
    secret: 'Comme dans six, le x fait le bruit du s.',
  },
]

export const NUMBERS: readonly number[] = WORDS.map((w) => w.n)

/** Une partie = tous les nombres, une fois chacun. */
export const ITEMS_PER_RUN = WORDS.length

/** Clavier de la dictée : les lettres des mots, et celles qu'on mettrait à l'oreille. */
export const KEYBOARD: readonly string[] = [...'acdefhikmnopqrstuvxz']

export function wordOf(n: number): NumberWord {
  const word = WORDS.find((w) => w.n === n)
  if (!word) throw new Error(`rue-des-nombres : ${n} n'a pas de maison`)
  return word
}

export function spell(word: NumberWord): string {
  return word.pieces.map((p) => p.text).join('')
}

// ------------------------------------------------------------
// Un mot à écrire
// ------------------------------------------------------------

export interface RdnItem {
  n: number
  tier: TierId
  mode: Mode
  skill: TierSkill
  /** Ce qu'il faut poser, case par case. */
  answer: readonly string[]
  /** Cases déjà écrites au départ. */
  given: readonly boolean[]
  /** Morceaux ou lettres proposés. Un morceau ne sert qu'une fois, une lettre autant qu'on veut. */
  keys: readonly string[]
  /** Le mot se montre avant de se cacher. */
  look: boolean
  /** Le nombre de cases est montré. */
  counted: boolean
  /** Le chiffre n'est pas écrit sur la maison : il faut l'écouter. */
  heardOnly: boolean
}

function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i])
}

/** Mélange, sans jamais donner la réponse toute rangée. */
function scramble(keys: readonly string[], answer: readonly string[]): string[] {
  let mixed = shuffle(keys)
  while (sameOrder(mixed, answer)) mixed = shuffle(keys)
  return mixed
}

export function generateItem(tier: TierId, level: number, n: number): RdnItem {
  const word = wordOf(n)
  const letters = [...spell(word)]
  const mode = MODES[tier]
  const base = { n, tier, mode, skill: TIER_SKILLS[tier], look: false, counted: true, heardOnly: false }

  if (mode === 'pieces') {
    const answer = word.pieces.map((p) => p.text)
    // « un » n'a qu'un morceau : il lui faut au moins un intrus.
    const lures = word.lurePieces.slice(0, Math.max(level, answer.length === 1 ? 1 : 0))
    return {
      ...base,
      answer,
      given: answer.map(() => false),
      keys: scramble([...answer, ...lures], answer),
      look: level < MAX_TUNER_LEVEL,
    }
  }

  if (mode === 'gaps') {
    const gaps = word.tricky.slice(0, level + 1)
    const wanted = [...new Set(gaps.map((i) => letters[i]))]
    const lures = word.lureLetters.filter((l) => !wanted.includes(l))
    return {
      ...base,
      answer: letters,
      given: letters.map((_, i) => !gaps.includes(i)),
      keys: shuffle([...wanted, ...lures.slice(0, GAP_KEYS - wanted.length)]),
    }
  }

  return {
    ...base,
    answer: letters,
    given: letters.map(() => false),
    keys: KEYBOARD,
    counted: level === 0,
    heardOnly: level >= MAX_TUNER_LEVEL,
  }
}

/** La première fois on descend la rue dans l'ordre ; ensuite, dans le désordre. */
export function runOrder(p: RdnProgress): number[] {
  return Object.keys(p.lit).length === 0 ? [...NUMBERS] : shuffle(NUMBERS)
}

// ------------------------------------------------------------
// Les cases de la pancarte
// ------------------------------------------------------------

export interface Cell {
  text: string
  /** Touche d'où vient la lettre ; null pour une lettre écrite d'avance. */
  key: number | null
  /** Ne bouge plus : donnée au départ, ou juste à l'essai d'avant. */
  fixed: boolean
}

export type Cells = readonly (Cell | null)[]

export function startCells(it: RdnItem): Cells {
  if (!it.counted) return []
  return it.answer.map((text, i) => (it.given[i] ? { text, key: null, fixed: true } : null))
}

/** Pose une touche dans la première case libre. Sans place ou morceau déjà pris : rien ne change. */
export function place(it: RdnItem, cells: Cells, key: number, counted: boolean): Cells {
  if (it.mode === 'pieces' && cells.some((c) => c?.key === key)) return cells
  const cell: Cell = { text: it.keys[key], key, fixed: false }
  if (!counted) return cells.length >= MAX_TYPED ? cells : [...cells, cell]
  const free = cells.indexOf(null)
  return free === -1 ? cells : cells.map((c, i) => (i === free ? cell : c))
}

/** Enlève la lettre d'une case (les cases comptées restent, vides). */
export function removeAt(cells: Cells, index: number, counted: boolean): Cells {
  const cell = cells[index]
  if (!cell || cell.fixed) return cells
  return counted ? cells.map((c, i) => (i === index ? null : c)) : cells.filter((_, i) => i !== index)
}

/** Position de la dernière lettre posée par l'enfant, -1 s'il n'y en a pas. */
export function lastPlaced(cells: Cells): number {
  return cells.reduce((last, c, i) => (c && !c.fixed ? i : last), -1)
}

export function isReady(cells: Cells): boolean {
  return cells.length > 0 && cells.every((c) => c !== null)
}

export interface Verdict {
  right: boolean
  /** Ça se prononce comme le mot : il ne manque que le secret d'orthographe. */
  soundsRight: boolean
  /** Ce qui reste pour l'essai suivant : les lettres justes, dans leurs cases. */
  kept: Cells
}

export function judge(it: RdnItem, cells: Cells, counted: boolean): Verdict {
  const typed = cells.map((c) => c?.text ?? '')
  const text = typed.join('')
  const word = wordOf(it.n)
  // Sans cases comptées, une lettre oubliée décale tout : on aligne « uit » sur « huit ».
  const from = counted ? it.answer.map((a, i) => (typed[i] === a ? i : -1)) : align(typed, it.answer)
  return {
    right: text === spell(word),
    soundsRight: word.sounds.test(text),
    kept: from.map((i) => {
      const cell = i === -1 ? null : cells[i]
      return cell ? { ...cell, fixed: true } : null
    }),
  }
}

/** Plus longue suite commune : pour chaque case de `answer`, la position tapée qui lui va, sinon -1. */
function align(typed: readonly string[], answer: readonly string[]): number[] {
  const best = Array.from({ length: typed.length + 1 }, () =>
    Array<number>(answer.length + 1).fill(0),
  )
  for (let i = typed.length - 1; i >= 0; i--) {
    for (let j = answer.length - 1; j >= 0; j--) {
      best[i][j] =
        typed[i] === answer[j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1])
    }
  }
  const from = Array<number>(answer.length).fill(-1)
  let i = 0
  let j = 0
  while (i < typed.length && j < answer.length) {
    if (typed[i] === answer[j]) from[j++] = i++
    else if (best[i + 1][j] >= best[i][j + 1]) i++
    else j++
  }
  return from
}

// ------------------------------------------------------------
// Score, paliers et maisons allumées
// ------------------------------------------------------------

/** Étoiles sur les PREMIERS essais uniquement (règle commune ENGINE.md). */
export function starsFor(firstTryCorrect: number, total: number): 1 | 2 | 3 {
  const ratio = total > 0 ? firstTryCorrect / total : 0
  if (ratio >= 0.9) return 3
  if (ratio >= 0.7) return 2
  return 1
}

export interface RdnProgress {
  bestStars: Record<number, 0 | 1 | 2 | 3>
  unlockedTier: number
  runs: number
  /** Maison → 1 fenêtres allumées, 2 jardin fleuri, 3 étoile sur le toit. Absente = éteinte. */
  lit: Record<number, number>
}

export const FRESH_PROGRESS: RdnProgress = { bestStars: {}, unlockedTier: 0, runs: 0, lit: {} }

/** Allume une maison écrite sans erreur ni coup d'œil. Ne l'éteint jamais. */
export function lightHouse(p: RdnProgress, n: number, tier: TierId): RdnProgress {
  return { ...p, lit: { ...p.lit, [n]: Math.max(p.lit[n] ?? 0, tier + 1) } }
}

export function streetDone(p: RdnProgress): boolean {
  return NUMBERS.every((n) => (p.lit[n] ?? 0) >= TIER_COUNT)
}

/** Applique le résultat d'une partie : meilleur score + déblocage à 2 étoiles. */
export function applyRun(p: RdnProgress, tier: TierId, stars: 1 | 2 | 3): RdnProgress {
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
