import { describe, expect, it } from 'vitest'
import { SKILLS_BY_ID } from '@/content/skill-map'
import { reopenTiers } from '@/engine/tiers'
import { GAMES_BY_ID } from '@/games.manifest'
import {
  applyRun,
  checkAnswer,
  explain,
  familyOf,
  FRESH_PROGRESS,
  generateItem,
  isBoardDone,
  ITEMS_PER_RUN,
  LEVEL_PLANS,
  MAX_TUNER_LEVEL,
  maxLevel,
  neededPlacements,
  startBoard,
  starsFor,
  sumsOf,
  tapBoard,
  TIER_COUNT,
  TIER_SKILLS,
  TIER_SPECS,
} from './logic'
import type {
  Board,
  CavItem,
  CavProgress,
  Family,
  Frame,
  HundredTier,
  Piece,
  SmallTier,
  Sum,
  TierId,
} from './logic'

const DRAWS = 200
/** Les paliers « jusqu'à 20 » ; ceux « jusqu'à 100 » ont leurs tests en bas. */
const ALL_TIERS: readonly SmallTier[] = [0, 1, 2, 3]
const ALL_LEVELS: readonly number[] = [0, MAX_TUNER_LEVEL]

function draws(tier: TierId, level: number, n = DRAWS): CavItem[] {
  return Array.from({ length: n }, () => generateItem(tier, level))
}

/** Item construit à la main pour tester la validation seule. */
function manualItem(partial: Partial<CavItem> & Pick<CavItem, 'answer'>): CavItem {
  return {
    tier: 0,
    op: 'add',
    a: 1,
    b: partial.answer - 1,
    main: partial.answer,
    skill: 'ma.cp.add10',
    mode: 'move',
    ...partial,
  }
}

describe('generateItem — invariants communs (tous paliers, tous niveaux)', () => {
  it('arithmétique exacte, opérandes ≥ 1, JAMAIS de résultat négatif', () => {
    for (const tier of ALL_TIERS) {
      for (const level of ALL_LEVELS) {
        for (const item of draws(tier, level)) {
          expect(Number.isInteger(item.a)).toBe(true)
          expect(Number.isInteger(item.b)).toBe(true)
          expect(item.a).toBeGreaterThanOrEqual(1)
          expect(item.b).toBeGreaterThanOrEqual(1)
          if (item.op === 'add') {
            expect(item.answer).toBe(item.a + item.b)
            expect(item.main).toBe(item.a + item.b)
          } else {
            // soustraction : diminuende toujours ≥ soustracteur
            expect(item.a).toBeGreaterThanOrEqual(item.b)
            expect(item.answer).toBe(item.a - item.b)
            expect(item.main).toBe(item.a)
          }
          expect(item.answer).toBeGreaterThanOrEqual(1)
        }
      }
    }
  })

  it('le « grand nombre » respecte la plage du palier × niveau de Tuner', () => {
    for (const tier of ALL_TIERS) {
      for (const level of ALL_LEVELS) {
        const [lo, hi] = TIER_SPECS[tier].mainRanges[level]
        for (const item of draws(tier, level)) {
          expect(item.main).toBeGreaterThanOrEqual(lo)
          expect(item.main).toBeLessThanOrEqual(hi)
        }
      }
    }
  })

  it('chaque item est résoluble : la réponse exacte valide toujours', () => {
    for (const tier of ALL_TIERS) {
      for (const level of ALL_LEVELS) {
        for (const item of draws(tier, level, 100)) {
          expect(checkAnswer(item, String(item.answer))).toBe(true)
        }
      }
    }
  })

  it('un niveau de Tuner hors bornes est ramené dans [0..MAX]', () => {
    for (let i = 0; i < 50; i++) {
      const low = generateItem(0, -3)
      const high = generateItem(0, 99)
      const [lo0, hi0] = TIER_SPECS[0].mainRanges[0]
      const [lo1, hi1] = TIER_SPECS[0].mainRanges[MAX_TUNER_LEVEL]
      expect(low.main).toBeGreaterThanOrEqual(lo0)
      expect(low.main).toBeLessThanOrEqual(hi0)
      expect(high.main).toBeGreaterThanOrEqual(lo1)
      expect(high.main).toBeLessThanOrEqual(hi1)
    }
  })
})

describe('palier T0 — Les paniers (additions ≤ 10, concret)', () => {
  it('toujours une addition de skill ma.cp.add10, sommes ≤ 6 puis ≤ 10', () => {
    for (const level of ALL_LEVELS) {
      const cap = level === 0 ? 6 : 10
      for (const item of draws(0, level)) {
        expect(item.op).toBe('add')
        expect(item.skill).toBe('ma.cp.add10')
        expect(item.answer).toBeLessThanOrEqual(cap)
        expect(neededPlacements(item)).toBe(item.a + item.b)
      }
    }
  })
})

describe('palier T1 — Le singe chapardeur (soustractions ≤ 10)', () => {
  it('toujours une soustraction de skill ma.cp.sous10, panier ≤ 6 puis ≤ 10', () => {
    for (const level of ALL_LEVELS) {
      const cap = level === 0 ? 6 : 10
      for (const item of draws(1, level)) {
        expect(item.op).toBe('sub')
        expect(item.skill).toBe('ma.cp.sous10')
        expect(item.a).toBeLessThanOrEqual(cap)
        expect(item.b).toBeLessThan(item.a)
        // l'enfant donne exactement b objets au singe
        expect(neededPlacements(item)).toBe(item.b)
      }
    }
  })
})

describe('palier T2 — La boîte de dix (additions 11..20)', () => {
  it('franchit TOUJOURS la dizaine : a ≤ 10, b ≤ 10 et a + b ≥ 11', () => {
    for (const level of ALL_LEVELS) {
      const cap = level === 0 ? 14 : 20
      for (const item of draws(2, level)) {
        expect(item.op).toBe('add')
        expect(item.skill).toBe('ma.cp.add20')
        expect(item.a).toBeLessThanOrEqual(10)
        expect(item.b).toBeLessThanOrEqual(10)
        expect(item.answer).toBeGreaterThanOrEqual(11)
        expect(item.answer).toBeLessThanOrEqual(cap)
      }
    }
  })
})

describe('palier T3 — Le calcul de tête (mixte ≤ 20, abstrait)', () => {
  it('mélange réellement additions et soustractions dans les tirages', () => {
    for (const level of ALL_LEVELS) {
      const items = draws(3, level)
      expect(items.some((i) => i.op === 'add')).toBe(true)
      expect(items.some((i) => i.op === 'sub')).toBe(true)
    }
  })

  it('mapping de compétence exact selon l’opération et la plage', () => {
    for (const level of ALL_LEVELS) {
      for (const item of draws(3, level)) {
        if (item.op === 'add') {
          expect(item.skill).toBe(item.main > 10 ? 'ma.cp.add20' : 'ma.cp.add10')
        } else {
          expect(item.skill).toBe(item.main > 10 ? 'ma.cp.sous20' : 'ma.cp.sous10')
        }
      }
    }
  })

  it('plages : ≤ 14 au niveau 0, ≤ 20 au niveau 1 ; opérandes raisonnables CP', () => {
    for (const level of ALL_LEVELS) {
      const cap = level === 0 ? 14 : 20
      for (const item of draws(3, level)) {
        expect(item.main).toBeLessThanOrEqual(cap)
        if (item.op === 'add') {
          expect(item.a).toBeLessThanOrEqual(10)
          expect(item.b).toBeLessThanOrEqual(10)
        } else {
          expect(item.b).toBeLessThanOrEqual(9)
        }
        // pas d'objets à manipuler : NumPad direct
        expect(neededPlacements(item)).toBe(0)
      }
    }
  })
})

describe('avoid — jamais deux fois le même calcul de suite', () => {
  it('T0 niveau 0 : le grand nombre évité ne ressort jamais', () => {
    for (let i = 0; i < 100; i++) expect(generateItem(0, 0, 5).main).not.toBe(5)
  })

  it('T1 niveau 1 : le panier de départ évité ne ressort jamais', () => {
    for (let i = 0; i < 100; i++) expect(generateItem(1, 1, 8).main).not.toBe(8)
  })

  it('T2 niveau 0 : la somme évitée ne ressort jamais', () => {
    for (let i = 0; i < 100; i++) expect(generateItem(2, 0, 12).main).not.toBe(12)
  })

  it('T3 niveau 1 : le grand nombre évité ne ressort jamais', () => {
    for (let i = 0; i < 100; i++) expect(generateItem(3, 1, 13).main).not.toBe(13)
  })

  it('avoid hors plage : la génération reste valide', () => {
    for (let i = 0; i < 50; i++) {
      const item = generateItem(0, 0, 99)
      expect(item.main).toBeGreaterThanOrEqual(3)
      expect(item.main).toBeLessThanOrEqual(6)
    }
  })
})

describe('checkAnswer — validation de la saisie NumPad', () => {
  it('accepte la réponse exacte, y compris avec un zéro de tête', () => {
    const item = manualItem({ answer: 7 })
    expect(checkAnswer(item, '7')).toBe(true)
    expect(checkAnswer(item, '07')).toBe(true)
  })

  it('refuse une réponse différente, vide ou non numérique', () => {
    const item = manualItem({ answer: 7 })
    expect(checkAnswer(item, '8')).toBe(false)
    expect(checkAnswer(item, '17')).toBe(false)
    expect(checkAnswer(item, '')).toBe(false)
    expect(checkAnswer(item, ' 7')).toBe(false)
    expect(checkAnswer(item, '7a')).toBe(false)
  })

  it('réponses à deux chiffres', () => {
    const item = manualItem({ answer: 14 })
    expect(checkAnswer(item, '14')).toBe(true)
    expect(checkAnswer(item, '4')).toBe(false)
    expect(checkAnswer(item, '41')).toBe(false)
  })
})

describe('starsFor — score honnête sur les premiers essais', () => {
  it('seuils ≥90 % → 3, ≥70 % → 2, sinon 1', () => {
    expect(starsFor(8, ITEMS_PER_RUN)).toBe(3)
    expect(starsFor(7, ITEMS_PER_RUN)).toBe(2) // 87,5 %
    expect(starsFor(6, ITEMS_PER_RUN)).toBe(2) // 75 %
    expect(starsFor(5, ITEMS_PER_RUN)).toBe(1) // 62,5 %
    expect(starsFor(0, ITEMS_PER_RUN)).toBe(1)
  })

  it('bornes exactes : 9/10 → 3 et 7/10 → 2', () => {
    expect(starsFor(9, 10)).toBe(3)
    expect(starsFor(7, 10)).toBe(2)
  })
})

describe('applyRun — progression et déblocage des paliers', () => {
  it('2 étoiles débloquent le palier suivant, 1 étoile non', () => {
    const after2 = applyRun({ ...FRESH_PROGRESS }, 0, 2)
    expect(after2.unlockedTier).toBe(1)
    const after1 = applyRun({ ...FRESH_PROGRESS }, 0, 1)
    expect(after1.unlockedTier).toBe(0)
  })

  it('bestStars conserve le meilleur score et runs s’incrémente', () => {
    let p: CavProgress = { ...FRESH_PROGRESS }
    p = applyRun(p, 0, 3)
    p = applyRun(p, 0, 1)
    expect(p.bestStars[0]).toBe(3)
    expect(p.runs).toBe(2)
  })

  it('le dernier palier ne débloque rien au-delà de lui-même', () => {
    const p = applyRun({ bestStars: {}, unlockedTier: 5, runs: 0 }, 5, 3)
    expect(p.unlockedTier).toBe(TIER_COUNT - 1)
  })

  it('T4 puis T5 s’ouvrent à la suite des anciens paliers', () => {
    const afterT3 = applyRun({ bestStars: { 2: 2 }, unlockedTier: 3, runs: 5 }, 3, 2)
    expect(afterT3.unlockedTier).toBe(4)
    expect(applyRun(afterT3, 4, 1).unlockedTier).toBe(4)
    expect(applyRun(afterT3, 4, 2).unlockedTier).toBe(5)
  })

  it('un enfant qui avait déjà tout réussi trouve T4 ouvert, étoiles intactes', () => {
    const old: CavProgress = { bestStars: { 0: 3, 1: 3, 2: 2, 3: 2 }, unlockedTier: 3, runs: 14 }
    expect(reopenTiers(old, TIER_COUNT)).toEqual({ ...old, unlockedTier: 4 })
  })

  it('un déblocage déjà acquis ne régresse jamais', () => {
    const p = applyRun({ bestStars: { 2: 3 }, unlockedTier: 3, runs: 5 }, 0, 1)
    expect(p.unlockedTier).toBe(3)
  })

  it('ne mute jamais la progression passée en entrée', () => {
    const before: CavProgress = { bestStars: { 0: 1 }, unlockedTier: 0, runs: 1 }
    applyRun(before, 0, 3)
    expect(before).toEqual({ bestStars: { 0: 1 }, unlockedTier: 0, runs: 1 })
  })
})

describe('cohérence avec le skill-map et le manifest', () => {
  it('chaque skill de TIER_SKILLS existe dans le SKILL_MAP', () => {
    for (const skill of TIER_SKILLS) {
      expect(SKILLS_BY_ID.has(skill)).toBe(true)
    }
  })

  it('TIER_SKILLS correspond aux skills du manifest (une fois l’entrée câblée)', () => {
    // L'entrée manifest est câblée par l'orchestrateur après ce jeu :
    // on ne valide l'égalité que si elle existe déjà.
    const meta = GAMES_BY_ID.get('calcul-aventure')
    if (meta) expect(meta.skills).toEqual([...TIER_SKILLS])
  })
})

// ============================================================
// T4 « Le saut de dizaine » et T5 « Dizaines et unités »
// ============================================================

const HUNDRED_TIERS: readonly HundredTier[] = [4, 5]
const FAMILIES: readonly Family[] = [
  'bridge-up',
  'break-ten',
  'bridge-down',
  'units',
  'tens',
  'two-numbers',
]

function levelsOf(tier: TierId): number[] {
  return Array.from({ length: maxLevel(tier) + 1 }, (_, l) => l)
}

function resultOf({ op, a, b }: Sum): number {
  return op === 'add' ? a + b : a - b
}

/** Tous les calculs possibles de T4 et T5 (environ 4 000). Les boucles qui les
 *  parcourent relèvent les anomalies et n'appellent `expect` qu'à la fin : un
 *  `expect` par calcul prendrait plusieurs secondes. */
const ALL_SUMS = FAMILIES.flatMap((f) => sumsOf(f, 99))

function show({ op, a, b }: Sum): string {
  return `${a} ${op === 'add' ? '+' : '-'} ${b}`
}

describe('familles de calcul jusqu’à 100', () => {
  it('range les exemples du programme dans la bonne famille', () => {
    expect(familyOf('add', 47, 8)).toBe('bridge-up')
    expect(familyOf('sub', 50, 6)).toBe('break-ten')
    expect(familyOf('sub', 52, 7)).toBe('bridge-down')
    expect(familyOf('add', 32, 4)).toBe('units')
    expect(familyOf('sub', 58, 5)).toBe('units')
    expect(familyOf('sub', 76, 30)).toBe('tens')
    expect(familyOf('add', 47, 20)).toBe('tens')
    expect(familyOf('add', 47, 28)).toBe('two-numbers')
  })

  it('écarte ce qui ne s’entraîne pas ici', () => {
    expect(familyOf('add', 47, 3)).toBeNull() // tombe pile
    expect(familyOf('sub', 52, 2)).toBeNull()
    expect(familyOf('add', 40, 8)).toBeNull() // se lit sans calculer
    expect(familyOf('add', 37, 9)).toBeNull() // + 9 : autre procédure (+ 10 − 1)
    expect(familyOf('add', 60, 50)).toBeNull() // dépasse 99
    expect(familyOf('sub', 47, 28)).toBeNull() // deux retenues : pas au programme du CP
    expect(familyOf('add', 7, 8)).toBeNull() // déjà travaillé à T2
  })

  it('chaque famille a de quoi varier, même à son cran le plus serré', () => {
    for (const tier of HUNDRED_TIERS) {
      for (const plan of LEVEL_PLANS[tier]) {
        for (const { family } of plan.drills) {
          const mains = new Set(sumsOf(family, plan.max).map((s) => (s.op === 'add' ? s.a + s.b : s.a)))
          expect(mains.size).toBeGreaterThanOrEqual(4)
        }
      }
    }
  })

  it('chaque famille se découvre en déplaçant ou en regardant avant le calcul de tête', () => {
    for (const tier of HUNDRED_TIERS) {
      const firstMode = new Map<Family, string>()
      for (const plan of LEVEL_PLANS[tier]) {
        for (const { family, mode } of plan.drills) {
          if (!firstMode.has(family)) firstMode.set(family, mode)
        }
      }
      // « units » (32 + 4) ne demande aucun geste nouveau : de tête tout de suite.
      for (const [family, mode] of firstMode) expect(mode).toBe(family === 'units' ? 'mental' : 'move')
    }
  })
})

describe('generateItem — T4 et T5', () => {
  it('résultat exact, entre 10 et 99, sous le plafond du cran, famille et mode du cran', () => {
    for (const tier of HUNDRED_TIERS) {
      for (const level of levelsOf(tier)) {
        const plan = LEVEL_PLANS[tier][level]
        for (const item of draws(tier, level)) {
          expect(item.answer).toBe(resultOf(item))
          expect(item.main).toBe(item.op === 'add' ? item.answer : item.a)
          expect(item.answer).toBeGreaterThanOrEqual(10)
          expect(item.main).toBeLessThanOrEqual(plan.max)
          expect(item.family).toBe(familyOf(item.op, item.a, item.b))
          expect(plan.drills).toContainEqual({ family: item.family, mode: item.mode })
          expect(checkAnswer(item, String(item.answer))).toBe(true)
          expect(neededPlacements(item)).toBe(0)
        }
      }
    }
  })

  it('compétence : le passage de la dizaine en moins est du CE1, le reste du CP', () => {
    for (const tier of HUNDRED_TIERS) {
      for (const level of levelsOf(tier)) {
        for (const item of draws(tier, level)) {
          if (item.family === 'break-ten') expect(item.skill).toBe('ma.cp.calc.casser-dizaine')
          else if (item.family === 'tens') expect(item.skill).toBe('ma.cp.calc.dizaines')
          else if (item.family === 'two-numbers') expect(item.skill).toBe('ma.cp.calc.deux-nombres')
          else if (item.op === 'add') expect(item.skill).toBe('ma.cp.calc.ajouter-unites')
          else expect(item.skill).toBe('ma.ce1.calc.enlever-unites')
        }
      }
    }
  })

  it('alterne les familles dès que le cran en propose plusieurs', () => {
    for (const tier of HUNDRED_TIERS) {
      for (const level of levelsOf(tier)) {
        const { drills } = LEVEL_PLANS[tier][level]
        let last = generateItem(tier, level)
        for (let i = 0; i < 100; i++) {
          const next = generateItem(tier, level, last.main, last.family)
          expect(next.main).not.toBe(last.main)
          if (drills.length > 1) expect(next.family).not.toBe(last.family)
          last = next
        }
      }
    }
  })

  it('T5 de tête : des sommes avec et sans nouvelle dizaine', () => {
    const items = draws(5, 3).filter((i) => i.family === 'two-numbers')
    const crosses = (i: CavItem): boolean => (i.a % 10) + (i.b % 10) >= 10
    expect(items.some(crosses)).toBe(true)
    expect(items.some((i) => !crosses(i))).toBe(true)
  })

  it('cran hors bornes ramené dans la liste', () => {
    expect(maxLevel(0)).toBe(MAX_TUNER_LEVEL)
    expect(maxLevel(4)).toBe(3)
    for (let i = 0; i < 50; i++) {
      expect(generateItem(4, -2).mode).toBe('move')
      expect(generateItem(5, 99).mode).toBe('mental')
    }
  })
})

describe('tapBoard — le plateau de boîtes de dix', () => {
  const inBasket = (b: Board): number => b.boxes * 10 + b.units
  const toMove = (b: Board): number => b.moreBoxes * 10 + b.moreUnits

  /** Joue jusqu'au bout en essayant d'abord la pièce `first`. */
  function play(sum: Sum, first: Piece): { board: Board; events: string[]; lost: boolean } {
    const second: Piece = first === 'box' ? 'unit' : 'box'
    let board = startBoard(sum)
    const events: string[] = []
    let lost = false
    while (!isBoardDone(board)) {
      const move = tapBoard(sum.op, board, first) ?? tapBoard(sum.op, board, second)
      if (!move || events.length > 30) throw new Error(`bloqué : ${show(sum)}`)
      board = move.board
      events.push(move.event)
      // Rien ne se perd : ce qui entre au panier vient de la réserve, ce qui en sort va au singe.
      const rest = sum.op === 'add' ? inBasket(board) + toMove(board) : inBasket(board) - toMove(board)
      const least = Math.min(board.boxes, board.units, board.moreBoxes, board.moreUnits)
      if (rest !== resultOf(sum) || least < 0) lost = true
    }
    return { board, events, lost }
  }

  it('mène toujours au bon résultat, quel que soit l’ordre des gestes', () => {
    const wrong: string[] = []
    for (const sum of ALL_SUMS) {
      for (const first of ['box', 'unit'] as const) {
        const { board, lost } = play(sum, first)
        if (lost || board.units > 9 || inBasket(board) !== resultOf(sum)) wrong.push(show(sum))
      }
    }
    expect(ALL_SUMS.length).toBeGreaterThan(3000)
    expect(wrong).toEqual([])
  })

  it('47 + 8 : la boîte se ferme au troisième objet, il en reste cinq dehors', () => {
    const { board, events } = play({ op: 'add', a: 47, b: 8 }, 'unit')
    expect(events.indexOf('sealed')).toBe(2)
    expect(board).toEqual({ boxes: 5, units: 5, moreBoxes: 0, moreUnits: 0 })
  })

  it('50 − 6 : il faut d’abord ouvrir une boîte, une seule', () => {
    const start = startBoard({ op: 'sub', a: 50, b: 6 })
    expect(tapBoard('sub', start, 'unit')).toBeNull()
    const { events } = play({ op: 'sub', a: 50, b: 6 }, 'box')
    expect(events[0]).toBe('opened')
    expect(events.filter((e) => e === 'opened')).toHaveLength(1)
  })

  it('76 − 30 : le singe ne veut que des boîtes', () => {
    const start = startBoard({ op: 'sub', a: 76, b: 30 })
    expect(tapBoard('sub', start, 'unit')).toBeNull()
    expect(play({ op: 'sub', a: 76, b: 30 }, 'box').events).toEqual(['moved', 'moved', 'moved'])
  })

  it('58 − 5 : pas besoin d’ouvrir une boîte, elle ne s’ouvre pas', () => {
    const start = startBoard({ op: 'sub', a: 58, b: 5 })
    expect(tapBoard('sub', start, 'box')).toBeNull()
  })

  it('une fois fini, plus rien ne bouge', () => {
    for (const sum of [{ op: 'add', a: 47, b: 28 }, { op: 'sub', a: 52, b: 7 }] as const) {
      const { board } = play(sum, 'unit')
      expect(tapBoard(sum.op, board, 'box')).toBeNull()
      expect(tapBoard(sum.op, board, 'unit')).toBeNull()
    }
  })
})

describe('explain — l’explication d’une erreur', () => {
  const total = (f: Frame): number =>
    (f.boxes + f.dimBoxes + f.goneBoxes) * 10 + f.units + f.dimUnits + f.goneUnits

  it('chaque étape est une égalité juste, la dernière donne la réponse', () => {
    // Chaque nombre dit doit avoir son clip « nombre.N ».
    const sayable = (n: number): boolean => Number.isInteger(n) && n >= 1 && n <= 100
    const wrong = ALL_SUMS.filter((sum) => {
      const steps = explain(sum)
      const right = steps.every((s) => s.total === resultOf(s) && [s.a, s.b, s.total].every(sayable))
      return steps.length < 2 || !right || steps[steps.length - 1].total !== resultOf(sum)
    })
    expect(wrong.map(show)).toEqual([])
  })

  it('les images montrent toujours tous les objets, et finissent sur le résultat', () => {
    const wrong = ALL_SUMS.filter((sum) => {
      const steps = explain(sum)
      const main = sum.op === 'add' ? sum.a + sum.b : sum.a
      const frames = steps.flatMap((s) => [s.before, s.after])
      const complete = frames.every((f) => total(f) === main && Math.min(...Object.values(f)) >= 0)
      const end = frames[frames.length - 1]
      const ends = end.boxes * 10 + end.units === resultOf(sum) && end.dimBoxes + end.dimUnits === 0
      return !complete || !ends
    })
    expect(wrong.map(show)).toEqual([])
  })

  it('suit les procédures du programme', () => {
    const said = (sum: Sum): string[] => explain(sum).map((s) => `${show(s)} = ${s.total}`)
    expect(said({ op: 'add', a: 47, b: 8 })).toEqual(['47 + 3 = 50', '50 + 5 = 55'])
    expect(said({ op: 'sub', a: 50, b: 6 })).toEqual(['10 - 6 = 4', '40 + 4 = 44'])
    expect(said({ op: 'sub', a: 52, b: 7 })).toEqual(['52 - 2 = 50', '50 - 5 = 45'])
    expect(said({ op: 'add', a: 32, b: 4 })).toEqual(['2 + 4 = 6', '30 + 6 = 36'])
    expect(said({ op: 'sub', a: 58, b: 5 })).toEqual(['8 - 5 = 3', '50 + 3 = 53'])
    expect(said({ op: 'sub', a: 76, b: 30 })).toEqual(['70 - 30 = 40', '40 + 6 = 46'])
    expect(said({ op: 'add', a: 47, b: 28 })).toEqual(['40 + 20 = 60', '7 + 8 = 15', '60 + 15 = 75'])
  })
})
