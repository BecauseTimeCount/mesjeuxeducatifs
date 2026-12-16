import { describe, expect, it } from 'vitest'
import { SKILLS_BY_ID } from '@/content/skill-map'
import { reopenTiers } from '@/engine/tiers'
import { GAMES_BY_ID } from '@/games.manifest'
import {
  applyRun,
  countFlags,
  cut,
  FLAG_CELLS,
  flagKey,
  FRESH_PROGRESS,
  generateItem,
  hoist,
  ITEMS_PER_RUN,
  judgeBoarding,
  judgeRaft,
  MAX_FACTOR,
  MAX_TUNER_LEVEL,
  plankSizes,
  poolOf,
  runningTotals,
  starsFor,
  TABLES,
  TIER_COUNT,
  TIER_SKILLS,
  tierOfFact,
  turn,
} from './logic'
import type { Asked, ParItem, ParProgress, Raft, TableTier, TierId } from './logic'

const ALL_TIERS: readonly TierId[] = [0, 1, 2, 3, 4]
const TABLE_TIERS: readonly TableTier[] = [1, 2, 3]
const LEVELS = [0, 1, 2] as const
const RUNS = 20

const keysOf = (rafts: readonly Raft[]): string[] => [...new Set(rafts.map(flagKey))].sort()
const ALL_KEYS = keysOf(TABLE_TIERS.flatMap((t) => poolOf(t, 1)))

/** Une partie entière ; `succeed` dit quels calculs passent du premier coup. */
function playRun(
  tier: TierId,
  level: number,
  flags: readonly string[] = [],
  succeed: (index: number) => boolean = () => true,
): { items: ParItem[]; flags: string[] } {
  const items: ParItem[] = []
  const history: Asked[] = []
  let hoisted = [...flags]
  for (let i = 0; i < ITEMS_PER_RUN; i++) {
    const item = generateItem(tier, level, hoisted, history)
    const ok = succeed(i)
    items.push(item)
    history.push({ rows: item.rows, seats: item.seats, ok })
    if (ok && item.mode !== 'build') hoisted = hoist(hoisted, item)
  }
  return { items, flags: hoisted }
}

function manyItems(tier: TierId, level: number, flags: readonly string[] = []): ParItem[] {
  return Array.from({ length: RUNS }, () => playRun(tier, level, flags).items).flat()
}

describe('generateItem — invariants de tous les paliers', () => {
  it('le total est le produit, les facteurs vont de 1 à 10', () => {
    for (const tier of ALL_TIERS) {
      for (const level of LEVELS) {
        for (const item of manyItems(tier, level)) {
          expect(item.total).toBe(item.rows * item.seats)
          expect(Math.min(item.rows, item.seats)).toBeGreaterThanOrEqual(1)
          expect(Math.max(item.rows, item.seats)).toBeLessThanOrEqual(MAX_FACTOR)
          expect(item.skill).toBe(TIER_SKILLS[tier])
        }
      }
    }
  })

  it('un cran hors bornes est ramené dans les bornes', () => {
    expect(generateItem(1, -4, [], []).cover).toBe('none')
    expect(generateItem(1, 99, [], []).cover).toBe('all')
  })

  it('la bâche monte avec le cran, jamais au chantier', () => {
    for (const tier of [1, 2, 3, 4] as const) {
      expect(LEVELS.map((l) => generateItem(tier, l, [], []).cover)).toEqual(['none', 'partly', 'all'])
    }
    expect(LEVELS.map((l) => generateItem(0, l, [], []).cover)).toEqual(['none', 'none', 'none'])
  })

  it('une partie sans erreur ne repose jamais la même question', () => {
    for (const tier of ALL_TIERS) {
      for (const level of LEVELS) {
        for (let run = 0; run < RUNS; run++) {
          const { items } = playRun(tier, level)
          // Le chantier n'a que 6 radeaux au premier cran : il n'évite alors que le dernier.
          const distinct = new Set(
            items.map((i) => (i.mode === 'call' ? flagKey(i) : `${i.rows} de ${i.seats}`)),
          )
          expect(distinct.size).toBe(Math.min(ITEMS_PER_RUN, poolOf(tier, level).length))
          for (let i = 1; i < items.length; i++) {
            expect([items[i].rows, items[i].seats]).not.toEqual([items[i - 1].rows, items[i - 1].seats])
          }
        }
      }
    }
  })
})

describe('T0 « Le chantier » — le sens de « fois »', () => {
  it('30 places au plus (CP), et jamais autant de planches que de places', () => {
    for (const level of LEVELS) {
      for (const item of manyItems(0, level)) {
        expect(item.mode).toBe('build')
        expect(item.total).toBeLessThanOrEqual(30)
        expect(item.rows).not.toBe(item.seats)
        expect(Math.min(item.rows, item.seats)).toBeGreaterThanOrEqual(2)
      }
    }
  })

  it('les trois crans ne partagent aucun radeau', () => {
    const ids = LEVELS.flatMap((l) => poolOf(0, l).map((r) => `${r.rows} de ${r.seats}`))
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('quatre planches au choix : la bonne, celle du radeau retourné, et leurs voisines', () => {
    for (const level of LEVELS) {
      for (const raft of poolOf(0, level)) {
        const sizes = plankSizes(raft)
        expect(sizes).toHaveLength(4)
        expect(sizes).toContain(raft.seats)
        expect(sizes).toContain(raft.rows)
        expect(new Set(sizes).size).toBe(4)
        expect(sizes).toEqual([...sizes].sort((a, b) => a - b))
        expect(sizes[0]).toBeGreaterThanOrEqual(2)
        expect(sizes[3]).toBeLessThanOrEqual(MAX_FACTOR)
      }
    }
    expect(plankSizes({ rows: 3, seats: 4 })).toEqual([2, 3, 4, 5])
  })
})

describe('judgeRaft — « 3 fois 4 places »', () => {
  const order = { rows: 3, seats: 4 }

  it('3 planches de 4 : juste', () => {
    expect(judgeRaft(order, [4, 4, 4])).toBe('right')
  })

  it('4 planches de 3 : le même radeau, tourné', () => {
    expect(judgeRaft(order, [3, 3, 3, 3])).toBe('turned')
  })

  it('12 places avec des planches différentes : ce n’est pas « 3 fois 4 »', () => {
    expect(judgeRaft(order, [5, 4, 3])).toBe('uneven')
  })

  it('la bonne planche, pas le bon nombre de fois', () => {
    expect(judgeRaft(order, [4, 4])).toBe('planks')
    expect(judgeRaft(order, [4, 4, 4, 4])).toBe('planks')
  })

  it('pas la bonne planche', () => {
    expect(judgeRaft(order, [5, 5, 5])).toBe('seats')
    expect(judgeRaft(order, [3, 3, 3])).toBe('seats')
    expect(judgeRaft(order, [2, 2, 2, 2, 2, 2])).toBe('seats')
  })

  it('tout radeau demandé peut être construit avec les planches proposées', () => {
    for (const level of LEVELS) {
      for (const raft of poolOf(0, level)) {
        const { rows, seats } = raft
        expect(judgeRaft(raft, Array<number>(rows).fill(seats))).toBe('right')
        expect(judgeRaft(raft, Array<number>(seats).fill(rows))).toBe('turned')
      }
    }
  })
})

describe('T1 à T3 — les tables', () => {
  it('chaque calcul contient une table du palier', () => {
    for (const tier of TABLE_TIERS) {
      for (const level of LEVELS) {
        for (const item of manyItems(tier, level)) {
          const inTable = TABLES[tier].includes(item.rows) || TABLES[tier].includes(item.seats)
          expect(inTable || (tier === 1 && item.total === 1)).toBe(true)
        }
      }
    }
  })

  it('au premier cran, l’autre facteur ne dépasse pas 5', () => {
    for (const tier of TABLE_TIERS) {
      for (const { rows, seats } of manyItems(tier, 0)) {
        const others = [
          ...(TABLES[tier].includes(rows) ? [seats] : []),
          ...(TABLES[tier].includes(seats) ? [rows] : []),
        ]
        expect(Math.min(1, ...others, rows, seats)).toBeLessThanOrEqual(5)
        expect(others.length === 0 || Math.min(...others) <= 5).toBe(true)
      }
    }
  })

  it('ensemble, les trois paliers couvrent les 100 cases du tableau', () => {
    expect(ALL_KEYS).toHaveLength(55)
    expect(countFlags(ALL_KEYS)).toBe(FLAG_CELLS)
  })

  it('le calcul est rangé dans la première table qui l’apprend', () => {
    expect(tierOfFact({ rows: 3, seats: 5 })).toBe(1)
    expect(tierOfFact({ rows: 4, seats: 8 })).toBe(2)
    expect(tierOfFact({ rows: 7, seats: 8 })).toBe(3)
    expect(tierOfFact({ rows: 1, seats: 1 })).toBe(1)
  })

  it('les radeaux se présentent dans les deux sens', () => {
    const items = manyItems(3, 2).filter((i) => i.rows !== i.seats)
    expect(items.some((i) => i.rows > i.seats)).toBe(true)
    expect(items.some((i) => i.rows < i.seats)).toBe(true)
  })

  it('les calculs sans fanion passent d’abord', () => {
    for (const tier of TABLE_TIERS) {
      const pool = keysOf(poolOf(tier, 1))
      for (let n = 0; n < RUNS; n++) {
        const missing = pool[n % pool.length]
        const flags = ALL_KEYS.filter((k) => k !== missing)
        expect(flagKey(generateItem(tier, 1, flags, []))).toBe(missing)
      }
    }
  })

  it('tout hissé : on revoit les calculs propres au palier, sans ×1', () => {
    for (const tier of TABLE_TIERS) {
      for (const level of [1, 2]) {
        for (const item of manyItems(tier, level, ALL_KEYS)) {
          expect(tierOfFact(item)).toBe(tier)
          expect(Math.min(item.rows, item.seats)).toBeGreaterThan(1)
        }
      }
    }
  })

  it('un enfant qui ne se trompe pas remplit le tableau', () => {
    let flags: string[] = []
    for (const tier of TABLE_TIERS) {
      // Une partie hisse huit fanions nouveaux, tant qu'il en reste dans la table.
      const runs = Math.ceil(poolOf(tier, 1).length / ITEMS_PER_RUN)
      for (let r = 0; r < runs; r++) flags = playRun(tier, 1, flags).flags
    }
    expect(countFlags(flags)).toBe(FLAG_CELLS)
  })
})

describe('un calcul raté revient dans la partie', () => {
  it('trois calculs plus tard, pas avant ; le radeau des tables revient retourné', () => {
    for (const tier of ALL_TIERS) {
      for (let run = 0; run < RUNS; run++) {
        const { items } = playRun(tier, 1, [], (i) => i !== 0)
        const [missed, a, b, c, again] = items
        const back = missed.mode === 'call' ? turn(missed) : missed
        expect([again.rows, again.seats]).toEqual([back.rows, back.seats])
        for (const other of [a, b, c]) {
          expect([other.rows, other.seats]).not.toEqual([missed.rows, missed.seats])
        }
      }
    }
  })

  it('réussi au retour, il ne revient plus', () => {
    for (let run = 0; run < RUNS; run++) {
      const { items } = playRun(3, 2, [], (i) => i !== 0)
      expect(items.filter((i) => flagKey(i) === flagKey(items[0]))).toHaveLength(2)
    }
  })

  it('deux calculs ratés reviennent chacun leur tour', () => {
    const history: Asked[] = [
      { rows: 7, seats: 8, ok: false },
      { rows: 6, seats: 9, ok: false },
      { rows: 6, seats: 6, ok: true },
      { rows: 7, seats: 7, ok: true },
    ]
    const fifth = generateItem(3, 2, [], history)
    expect([fifth.rows, fifth.seats]).toEqual([8, 7])
    const sixth = generateItem(3, 2, [], [...history, { rows: 8, seats: 7, ok: true }])
    expect([sixth.rows, sixth.seats]).toEqual([9, 6])
  })
})

describe('T4 « Le ponton bondé » — combien de planches ?', () => {
  it('une famille de tables par cran, et au moins deux planches', () => {
    for (const level of LEVELS) {
      for (const item of manyItems(4, level)) {
        expect(item.mode).toBe('planks')
        expect(TABLES[TABLE_TIERS[level]]).toContain(item.seats)
        expect(item.rows).toBeGreaterThanOrEqual(2)
      }
    }
  })
})

describe('judgeBoarding — l’erreur se voit sur le radeau', () => {
  it('places vides, passagers à quai, ou complet', () => {
    expect(judgeBoarding(24, 24)).toBe('right')
    expect(judgeBoarding(20, 24)).toBe('empty-seats')
    expect(judgeBoarding(25, 24)).toBe('left-behind')
  })
})

describe('tourner, couper, compter', () => {
  it('tourner garde le nombre de places et tout le reste de l’item', () => {
    const item = generateItem(2, 1, [], [])
    const turned = turn(item)
    expect(turned.rows * turned.seats).toBe(item.total)
    expect(turn(turned)).toEqual(item)
  })

  it('couper : cinq planches et le reste, sinon rien', () => {
    expect(cut({ rows: 7, seats: 6 })).toEqual([5, 2])
    expect(cut({ rows: 10, seats: 3 })).toEqual([5, 5])
    expect(cut({ rows: 5, seats: 9 })).toBeNull()
  })

  it('compter planche par planche', () => {
    expect(runningTotals({ rows: 3, seats: 4 })).toEqual([4, 8, 12])
    expect(runningTotals({ rows: 1, seats: 7 })).toEqual([7])
  })
})

describe('les fanions', () => {
  it('3 × 8 hisse aussi 8 × 3, et une seule fois', () => {
    const once = hoist([], { rows: 8, seats: 3 })
    expect(once).toEqual(['3x8'])
    expect(hoist(once, { rows: 3, seats: 8 })).toEqual(['3x8'])
    expect(countFlags(once)).toBe(2)
    expect(countFlags(hoist(once, { rows: 4, seats: 4 }))).toBe(3)
  })

  it('une entrée inconnue dans la sauvegarde ne fausse pas le compte', () => {
    expect(countFlags(['3x8', '8x3', '12x4', ''])).toBe(2)
  })
})

describe('étoiles et progression', () => {
  it('3 étoiles dès 90 %, 2 dès 70 %, sinon 1', () => {
    expect([8, 7, 6, 5, 0].map((n) => starsFor(n, ITEMS_PER_RUN))).toEqual([3, 2, 2, 1, 1])
  })

  it('le palier suivant s’ouvre à 2 étoiles ; les étoiles et les fanions restent', () => {
    const start: ParProgress = { ...FRESH_PROGRESS, flags: ['2x5'] }
    const one = applyRun(start, 0, 1)
    expect(one).toEqual({ bestStars: { 0: 1 }, unlockedTier: 0, runs: 1, flags: ['2x5'] })
    const two = applyRun(one, 0, 3)
    expect(two).toEqual({ bestStars: { 0: 3 }, unlockedTier: 1, runs: 2, flags: ['2x5'] })
    expect(applyRun(two, 0, 1).bestStars[0]).toBe(3)
  })

  it('le dernier palier n’en ouvre pas d’autre', () => {
    const done = applyRun({ ...FRESH_PROGRESS, unlockedTier: 4 }, 4, 3)
    expect(done.unlockedTier).toBe(TIER_COUNT - 1)
  })

  it('relue au chargement, une sauvegarde garde ses fanions', () => {
    const saved: ParProgress = { bestStars: { 0: 3, 1: 2 }, unlockedTier: 1, runs: 4, flags: ['2x5'] }
    expect(reopenTiers(saved, TIER_COUNT)).toEqual({ ...saved, unlockedTier: 2 })
  })
})

describe('cohérence avec le catalogue', () => {
  it('les compétences des paliers sont celles du manifest, et existent toutes', () => {
    expect([...TIER_SKILLS]).toEqual(GAMES_BY_ID.get('port-aux-radeaux')?.skills)
    for (const id of TIER_SKILLS) expect(SKILLS_BY_ID.has(id), id).toBe(true)
    expect(TIER_SKILLS).toHaveLength(TIER_COUNT)
  })

  it('chaque palier a ses trois crans', () => {
    for (const tier of ALL_TIERS) {
      for (let level = 0; level <= MAX_TUNER_LEVEL; level++) {
        expect(poolOf(tier, level).length).toBeGreaterThan(0)
      }
    }
  })
})
