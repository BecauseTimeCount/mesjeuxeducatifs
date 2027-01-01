import { describe, expect, it } from 'vitest'
import { numberToFrench } from '@/content/numbers'
import {
  applyRun,
  FRESH_PROGRESS,
  GAP_KEYS,
  generateItem,
  isReady,
  ITEMS_PER_RUN,
  judge,
  KEYBOARD,
  lastPlaced,
  lightHouse,
  MAX_TYPED,
  NUMBERS,
  place,
  removeAt,
  runOrder,
  spell,
  starsFor,
  startCells,
  streetDone,
  WORDS,
  wordOf,
} from './logic'
import type { Cells, RdnItem, TierId } from './logic'

const TIERS: readonly TierId[] = [0, 1, 2]
const LEVELS = [0, 1, 2]

/** Tape une suite de touches (par leur texte) comme le ferait l'enfant. */
function type(it: RdnItem, texts: readonly string[], counted = it.counted): Cells {
  return texts.reduce<Cells>((cells, text) => {
    const key = it.keys.findIndex(
      (k, i) => k === text && !(it.mode === 'pieces' && cells.some((c) => c?.key === i)),
    )
    expect(key, `touche « ${text} » absente`).toBeGreaterThanOrEqual(0)
    return place(it, cells, key, counted)
  }, startCells(it))
}

function solve(it: RdnItem): Cells {
  return type(it, it.answer.filter((_, i) => !it.given[i]))
}

describe('les mots', () => {
  it('de un à dix, écrits comme dans le reste de l’appli', () => {
    expect(NUMBERS).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    for (const w of WORDS) expect(spell(w)).toBe(numberToFrench(w.n))
  })

  it('les lettres fantômes sont celles qu’on n’entend pas', () => {
    const ghosts = WORDS.flatMap((w) =>
      w.pieces.filter((p) => p.sound === null).map((p) => `${spell(w)}:${p.text}`),
    )
    expect(ghosts).toEqual(['deux:x', 'trois:s', 'sept:p', 'huit:h'])
  })

  it('positions piégeuses valides et distinctes, intrus absents du mot', () => {
    for (const w of WORDS) {
      expect(new Set(w.tricky).size).toBe(w.tricky.length)
      for (const i of w.tricky) expect(spell(w)[i]).toBeDefined()
      const pieces = w.pieces.map((p) => p.text)
      expect(w.lurePieces).toHaveLength(2)
      for (const l of w.lurePieces) expect(pieces).not.toContain(l)
      expect(w.sounds.test(spell(w))).toBe(true)
    }
  })

  it('refuse un nombre sans maison', () => {
    expect(() => wordOf(11)).toThrow()
  })
})

describe('generateItem', () => {
  it('chaque item est faisable avec les touches proposées', () => {
    for (const tier of TIERS)
      for (const level of LEVELS)
        for (const n of NUMBERS)
          for (let i = 0; i < 20; i++) {
            const it = generateItem(tier, level, n)
            const cells = solve(it)
            expect(isReady(cells)).toBe(true)
            expect(judge(it, cells, it.counted).right).toBe(true)
          }
  })

  it('morceaux : jamais livrés dans l’ordre, toujours un choix à faire', () => {
    for (const level of LEVELS)
      for (const n of NUMBERS)
        for (let i = 0; i < 30; i++) {
          const it = generateItem(0, level, n)
          expect(it.keys.length).toBeGreaterThan(1)
          expect(it.keys.join('|')).not.toBe(it.answer.join('|'))
          expect(new Set(it.keys).size).toBe(it.keys.length)
        }
  })

  it('morceaux : le mot se montre d’abord, sauf au dernier cran', () => {
    expect(LEVELS.map((l) => generateItem(0, l, 4).look)).toEqual([true, true, false])
  })

  it('lettres perdues : la lettre fantôme manque dès le premier cran', () => {
    const missing = (n: number): string[] => {
      const it = generateItem(1, 0, n)
      return it.answer.filter((_, i) => !it.given[i])
    }
    expect(missing(2)).toEqual(['x'])
    expect(missing(3)).toEqual(['s'])
    expect(missing(7)).toEqual(['p'])
    expect(missing(8)).toEqual(['h'])
  })

  it('lettres perdues : plus de trous à chaque cran, touches uniques', () => {
    for (const n of NUMBERS) {
      const gaps = LEVELS.map((l) => generateItem(1, l, n).given.filter((g) => !g).length)
      expect(gaps).toEqual(n === 1 ? [1, 2, 2] : [1, 2, 3])
      for (const l of LEVELS) {
        const { keys } = generateItem(1, l, n)
        expect(keys).toHaveLength(GAP_KEYS)
        expect(new Set(keys).size).toBe(GAP_KEYS)
      }
    }
  })

  it('dictée : cases comptées, puis ligne libre, puis nombre seulement entendu', () => {
    const [a, b, c] = LEVELS.map((l) => generateItem(2, l, 7))
    expect([a.counted, b.counted, c.counted]).toEqual([true, false, false])
    expect([a.heardOnly, b.heardOnly, c.heardOnly]).toEqual([false, false, true])
  })

  it('dictée : le clavier a toutes les lettres, sans doublon', () => {
    expect(new Set(KEYBOARD).size).toBe(KEYBOARD.length)
    for (const w of WORDS) for (const l of spell(w)) expect(KEYBOARD).toContain(l)
  })
})

describe('les cases', () => {
  it('un morceau ne sert qu’une fois, une lettre autant qu’on veut', () => {
    const pieces = generateItem(0, 0, 2)
    const once = place(pieces, startCells(pieces), 0, true)
    expect(place(pieces, once, 0, true)).toBe(once)
    const write = generateItem(2, 0, 2)
    const twice = place(write, place(write, startCells(write), 0, true), 0, true)
    expect(twice.filter(Boolean)).toHaveLength(2)
  })

  it('remplit la première case libre, et s’arrête quand tout est plein', () => {
    const it = generateItem(2, 0, 10)
    const full = type(it, ['d', 'i', 'x'])
    expect(place(it, full, 0, true)).toBe(full)
    const holed = removeAt(full, 1, true)
    expect(holed.map((c) => c?.text)).toEqual(['d', undefined, 'x'])
    expect(type(it, []).length).toBe(3)
    expect(place(it, holed, it.keys.indexOf('a'), true).map((c) => c?.text)).toEqual(['d', 'a', 'x'])
  })

  it('ligne libre : se resserre quand on enlève, et a une limite', () => {
    const it = generateItem(2, 1, 10)
    expect(removeAt(type(it, ['d', 'i', 's']), 1, false).map((c) => c?.text)).toEqual(['d', 's'])
    expect(type(it, [...'aaaaaaaaaaaa'])).toHaveLength(MAX_TYPED)
  })

  it('une lettre donnée ne s’enlève pas', () => {
    const it = generateItem(1, 0, 2)
    const cells = startCells(it)
    expect(removeAt(cells, 0, true)).toBe(cells)
    expect(lastPlaced(cells)).toBe(-1)
    expect(lastPlaced(type(it, ['x']))).toBe(3)
  })

  it('rien à valider tant qu’il reste un trou', () => {
    expect(isReady([])).toBe(false)
    expect(isReady(startCells(generateItem(1, 0, 2)))).toBe(false)
  })
})

describe('judge', () => {
  const dictation = (n: number, text: string) => {
    const it = generateItem(2, 1, n)
    return judge(it, type(it, [...text]), false)
  }

  it('reconnaît ce qui sonne juste mais s’écrit autrement', () => {
    const byEar: Array<[number, string[]]> = [
      [1, ['in']],
      [2, ['deu', 'deus']],
      [3, ['troi', 'troa', 'troix']],
      [4, ['catre', 'katre', 'quatr']],
      [5, ['sink', 'cinc', 'sinq', 'cinqu']],
      [6, ['sis', 'siss', 'cis']],
      [7, ['set', 'sait', 'cet']],
      [8, ['uit', 'uite']],
      [9, ['neufe']],
      [10, ['dis', 'diss']],
    ]
    for (const [n, texts] of byEar)
      for (const text of texts) {
        const v = dictation(n, text)
        expect(v.right, text).toBe(false)
        expect(v.soundsRight, text).toBe(true)
      }
  })

  it('ne félicite pas l’oreille pour un autre mot', () => {
    for (const [n, text] of [[2, 'dix'], [6, 'dix'], [7, 'six'], [9, 'neu'], [4, 'quat']] as const)
      expect(dictation(n, text).soundsRight, text).toBe(false)
  })

  it('une lettre oubliée laisse les autres à leur place', () => {
    const kept = (n: number, text: string) => dictation(n, text).kept.map((c) => c?.text ?? '_').join('')
    expect(kept(8, 'uit')).toBe('_uit')
    expect(kept(7, 'set')).toBe('se_t')
    expect(kept(2, 'deu')).toBe('deu_')
    expect(kept(4, 'katre')).toBe('__atre')
    expect(kept(1, 'aaaa')).toBe('__')
  })

  it('cases comptées : ne garde que les lettres bien placées', () => {
    const it = generateItem(2, 0, 3)
    const { kept, right } = judge(it, type(it, [...'trios']), true)
    expect(right).toBe(false)
    expect(kept.map((c) => c?.text ?? '_').join('')).toBe('tr__s')
    expect(kept.every((c) => c === null || c.fixed)).toBe(true)
  })
})

describe('progression', () => {
  it('étoiles sur les premiers essais', () => {
    expect([10, 9, 8, 7, 6, 0].map((c) => starsFor(c, ITEMS_PER_RUN))).toEqual([3, 3, 2, 2, 1, 1])
  })

  it('la première partie suit la rue, les suivantes la mélangent', () => {
    expect(runOrder(FRESH_PROGRESS)).toEqual([...NUMBERS])
    const order = runOrder(lightHouse(FRESH_PROGRESS, 1, 0))
    expect([...order].sort((a, b) => a - b)).toEqual([...NUMBERS])
  })

  it('une maison gagne des décors, sans jamais en perdre', () => {
    const p = lightHouse(FRESH_PROGRESS, 4, 2)
    expect(p.lit[4]).toBe(3)
    expect(lightHouse(p, 4, 0).lit[4]).toBe(3)
    expect(FRESH_PROGRESS.lit).toEqual({})
  })

  it('la rue est finie quand toutes les maisons ont leur étoile', () => {
    const all = (tier: TierId) => NUMBERS.reduce((p, n) => lightHouse(p, n, tier), FRESH_PROGRESS)
    expect(streetDone(all(1))).toBe(false)
    expect(streetDone(all(2))).toBe(true)
  })

  it('deux étoiles ouvrent le palier suivant, jamais au-delà du dernier', () => {
    expect(applyRun(FRESH_PROGRESS, 0, 1).unlockedTier).toBe(0)
    expect(applyRun(FRESH_PROGRESS, 0, 2).unlockedTier).toBe(1)
    const last = applyRun({ ...FRESH_PROGRESS, unlockedTier: 2, bestStars: { 2: 3 } }, 2, 2)
    expect(last).toMatchObject({ unlockedTier: 2, runs: 1, bestStars: { 2: 3 } })
  })
})
