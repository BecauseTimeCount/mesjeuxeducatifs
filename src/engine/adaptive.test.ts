import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadTunerLevels, resumeTuner, Tuner } from '@/engine/adaptive'

// Stockage en mémoire à la place d'IndexedDB : une table par profil.
const fakeStorage = vi.hoisted(() => ({
  profileId: 'lea' as string | null,
  data: new Map<string, unknown>(),
}))

vi.mock('@/engine/storage', () => {
  const k = (key: string): string => `${fakeStorage.profileId ?? 'anon'}:${key}`
  return {
    getActiveProfileId: () => fakeStorage.profileId,
    pget: (key: string) => Promise.resolve(fakeStorage.data.get(k(key))),
    pset: (key: string, value: unknown) => {
      fakeStorage.data.set(k(key), value)
      return Promise.resolve()
    },
  }
})

/** Applique une séquence de résultats et renvoie les retours d'onResult. */
function play(t: Tuner, seq: readonly boolean[]): ('up' | 'down' | 'same')[] {
  return seq.map((ok) => t.onResult(ok))
}

describe('Tuner — cas nominaux', () => {
  it('démarre à min par défaut', () => {
    expect(new Tuner({ min: 1, max: 5 }).level).toBe(1)
  })

  it('démarre à start si fourni', () => {
    expect(new Tuner({ min: 1, max: 5, start: 3 }).level).toBe(3)
  })

  it('3 réussites consécutives → up', () => {
    const t = new Tuner({ min: 1, max: 5 })
    expect(play(t, [true, true, true])).toEqual(['same', 'same', 'up'])
    expect(t.level).toBe(2)
  })

  it('le compteur repart à zéro après un up : il faut 3 nouvelles réussites', () => {
    const t = new Tuner({ min: 1, max: 5 })
    play(t, [true, true, true]) // up → niveau 2
    expect(play(t, [true, true, true])).toEqual(['same', 'same', 'up'])
    expect(t.level).toBe(3)
  })

  it('un échec casse la série de réussites', () => {
    const t = new Tuner({ min: 1, max: 5 })
    expect(play(t, [true, true, false, true, true, true])).toEqual([
      'same',
      'same',
      'same',
      'same',
      'same',
      'up',
    ])
    expect(t.level).toBe(2)
  })

  it('2 échecs consécutifs → down', () => {
    const t = new Tuner({ min: 1, max: 5, start: 3 })
    expect(play(t, [false, false])).toEqual(['same', 'down'])
    expect(t.level).toBe(2)
  })

  it('des échecs isolés (entrecoupés de réussites) ne descendent jamais', () => {
    const t = new Tuner({ min: 1, max: 5, start: 3 })
    expect(play(t, [false, true, false, true, false])).toEqual([
      'same',
      'same',
      'same',
      'same',
      'same',
    ])
    expect(t.level).toBe(3)
  })

  it('4 échecs consécutifs → deux down (le compteur repart après chaque down)', () => {
    const t = new Tuner({ min: 1, max: 5, start: 3 })
    expect(play(t, [false, false, false, false])).toEqual(['same', 'down', 'same', 'down'])
    expect(t.level).toBe(1)
  })

  it('une réussite remet le compteur d’échecs à zéro', () => {
    const t = new Tuner({ min: 1, max: 5, start: 3 })
    expect(play(t, [false, true, false])).toEqual(['same', 'same', 'same'])
    expect(t.level).toBe(3)
  })
})

describe('Tuner — bornes', () => {
  it('plafonné à max : 3 réussites au plafond → same, le niveau ne bouge pas', () => {
    const t = new Tuner({ min: 1, max: 2, start: 2 })
    expect(play(t, [true, true, true])).toEqual(['same', 'same', 'same'])
    expect(t.level).toBe(2)
  })

  it('plancher à min : 2 échecs au plancher → same, le niveau ne bouge pas', () => {
    const t = new Tuner({ min: 1, max: 5, start: 1 })
    expect(play(t, [false, false])).toEqual(['same', 'same'])
    expect(t.level).toBe(1)
  })

  it('min === max : le niveau ne bouge jamais', () => {
    const t = new Tuner({ min: 2, max: 2 })
    expect(play(t, [true, true, true, false, false])).toEqual([
      'same',
      'same',
      'same',
      'same',
      'same',
    ])
    expect(t.level).toBe(2)
  })
})

describe('Tuner — reset', () => {
  it('reset() revient au niveau de départ', () => {
    const t = new Tuner({ min: 1, max: 5, start: 2 })
    play(t, [true, true, true]) // up → 3
    t.reset()
    expect(t.level).toBe(2)
  })

  it('reset() purge les compteurs : il faut 3 réussites complètes après', () => {
    const t = new Tuner({ min: 1, max: 5 })
    play(t, [true, true]) // 2 réussites en cours
    t.reset()
    expect(play(t, [true, true, true])).toEqual(['same', 'same', 'up'])
    expect(t.level).toBe(2)
  })
})

describe('resumeTuner — la difficulté reprend au niveau atteint', () => {
  /** Laisse aboutir les écritures « fire and forget ». */
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
  }
  // Une clé par test : la mémoire du module survit d'un test à l'autre.
  let n = 0
  let key = ''
  beforeEach(() => {
    fakeStorage.profileId = 'lea'
    fakeStorage.data.clear()
    key = `jeu-${++n}:1`
  })

  it('sans souvenir : démarre à min, ou à start si fourni', () => {
    expect(resumeTuner(key, { min: 0, max: 2 }).level).toBe(0)
    expect(resumeTuner(key, { min: 0, max: 2, start: 1 }).level).toBe(1)
  })

  it('la partie suivante repart du niveau atteint, pas du plus facile', () => {
    const first = resumeTuner(key, { min: 0, max: 2 })
    play(first, [true, true, true]) // up → niveau 1
    expect(resumeTuner(key, { min: 0, max: 2 }).level).toBe(1)
  })

  it('une descente est retenue aussi : on reprend plus bas', () => {
    play(resumeTuner(key, { min: 0, max: 2 }), [true, true, true, true, true, true]) // niveau 2
    play(resumeTuner(key, { min: 0, max: 2 }), [false, false]) // down → niveau 1
    expect(resumeTuner(key, { min: 0, max: 2 }).level).toBe(1)
  })

  it('reprendre ne garde pas les séries en cours : il faut 3 nouvelles réussites', () => {
    play(resumeTuner(key, { min: 0, max: 3 }), [true, true, true, true, true]) // niveau 1, série de 2
    const next = resumeTuner(key, { min: 0, max: 3 })
    expect(play(next, [true, true, true])).toEqual(['same', 'same', 'up'])
  })

  it('chaque palier a son propre niveau', () => {
    play(resumeTuner('jeu-paliers:1', { min: 0, max: 2 }), [true, true, true])
    expect(resumeTuner('jeu-paliers:2', { min: 0, max: 2 }).level).toBe(0)
    expect(resumeTuner('jeu-paliers:1', { min: 0, max: 2 }).level).toBe(1)
  })

  it('chaque profil a son propre niveau', () => {
    play(resumeTuner(key, { min: 0, max: 2 }), [true, true, true])
    fakeStorage.profileId = 'tom'
    expect(resumeTuner(key, { min: 0, max: 2 }).level).toBe(0)
    fakeStorage.profileId = 'lea'
    expect(resumeTuner(key, { min: 0, max: 2 }).level).toBe(1)
  })

  it('le souvenir est borné à [min, max] (bornes modifiées par une mise à jour)', async () => {
    fakeStorage.data.set('lea:tuner', { [key]: 5, 'autre:1': -3 })
    await loadTunerLevels()
    expect(resumeTuner(key, { min: 0, max: 2 }).level).toBe(2)
    expect(resumeTuner('autre:1', { min: 1, max: 3 }).level).toBe(1)
  })

  it('chaque changement de niveau est écrit dans le stockage, sans effacer les autres jeux', async () => {
    fakeStorage.data.set('lea:tuner', { 'autre-jeu:1': 2 })
    play(resumeTuner(key, { min: 0, max: 2 }), [true, true, true])
    await settle()
    expect(fakeStorage.data.get('lea:tuner')).toEqual({ 'autre-jeu:1': 2, [key]: 1 })
  })

  it('sans changement de niveau, rien n’est écrit', async () => {
    play(resumeTuner(key, { min: 0, max: 2 }), [true, false, true, true])
    await settle()
    expect(fakeStorage.data.has('lea:tuner')).toBe(false)
  })

  it('loadTunerLevels : au redémarrage de l’appli, le niveau stocké est retrouvé', async () => {
    fakeStorage.data.set('lea:tuner', { [key]: 2 })
    expect(resumeTuner(key, { min: 0, max: 2 }).level).toBe(0) // pas encore chargé
    await loadTunerLevels()
    expect(resumeTuner(key, { min: 0, max: 2 }).level).toBe(2)
  })
})
