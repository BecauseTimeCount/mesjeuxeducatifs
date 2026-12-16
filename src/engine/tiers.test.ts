import { describe, expect, it } from 'vitest'
import { reopenTiers } from './tiers'

describe('reopenTiers — un jeu à 4 paliers passe à 6', () => {
  it('ouvre le nouveau palier à un enfant qui avait réussi l’ancien dernier', () => {
    const saved = { bestStars: { 0: 3, 1: 3, 2: 2, 3: 2 }, unlockedTier: 3, runs: 12 }
    expect(reopenTiers(saved, 6).unlockedTier).toBe(4)
  })

  it('n’ouvre qu’UN palier : le suivant reste à gagner', () => {
    const saved = { bestStars: { 0: 3, 1: 3, 2: 3, 3: 3 }, unlockedTier: 3 }
    expect(reopenTiers(saved, 6).unlockedTier).toBe(4)
  })

  it('ancien dernier palier ouvert mais pas encore réussi : rien ne change', () => {
    expect(reopenTiers({ bestStars: { 0: 3, 1: 2, 2: 2 }, unlockedTier: 3 }, 6).unlockedTier).toBe(3)
    expect(reopenTiers({ bestStars: { 2: 2, 3: 1 }, unlockedTier: 3 }, 6).unlockedTier).toBe(3)
  })

  it('parcours en cours de route et première visite : inchangés', () => {
    expect(reopenTiers({ bestStars: { 0: 2 }, unlockedTier: 1 }, 6).unlockedTier).toBe(1)
    expect(reopenTiers({ bestStars: {}, unlockedTier: 0 }, 6).unlockedTier).toBe(0)
  })

  it('ne referme jamais un palier déjà ouvert', () => {
    expect(reopenTiers({ bestStars: { 0: 1 }, unlockedTier: 2 }, 6).unlockedTier).toBe(2)
  })

  it('reste dans la liste : dernier palier réussi, ou sauvegarde trop haute', () => {
    expect(reopenTiers({ bestStars: { 5: 3 }, unlockedTier: 5 }, 6).unlockedTier).toBe(5)
    expect(reopenTiers({ bestStars: {}, unlockedTier: 9 }, 6).unlockedTier).toBe(5)
  })

  it('accepte les étoiles rangées dans un tableau ou sous des clés texte', () => {
    expect(reopenTiers({ bestStars: [3, 3, 3, 2], unlockedTier: 3 }, 5).unlockedTier).toBe(4)
    const keyed: Record<string, number> = { '0': 3, '1': 3, '2': 3, '3': 3 }
    expect(reopenTiers({ bestStars: keyed, unlockedTier: 3 }, 5).unlockedTier).toBe(4)
  })

  it('garde le reste de la sauvegarde et ne mute pas l’entrée', () => {
    const saved = { bestStars: { 3: 3 }, unlockedTier: 3, runs: 7 }
    const open = reopenTiers(saved, 6)
    expect(open).toEqual({ bestStars: { 3: 3 }, unlockedTier: 4, runs: 7 })
    expect(saved.unlockedTier).toBe(3)
  })
})
