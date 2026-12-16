import { describe, expect, it } from 'vitest'
import corpus from './corpus.json'

// Smoke test : le module du jeu (et tout son graphe d'imports : engine,
// kit UI, manifest, corpus) se charge sans erreur et exporte un composant.
describe('port-aux-radeaux — module', () => {
  it('exporte un composant React par défaut', async () => {
    const mod = await import('./index')
    expect(typeof mod.default).toBe('function')
  })

  it('le corpus déclare la voix par défaut denise et des ids valides préfixés par.', () => {
    expect(corpus['voice-default']).toBe('denise')
    const ids = corpus.entries.map((e) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) {
      expect(id).toMatch(/^par\.[a-z0-9.-]+$/)
    }
  })

  it('les clips attendus par le jeu existent dans le corpus', () => {
    const ids = new Set(corpus.entries.map((e) => e.id))
    const oneToTen = Array.from({ length: 10 }, (_, i) => i + 1)
    const required = [
      'par.intro',
      ...[0, 1, 2, 3, 4].map((tier) => `par.niveau.${tier}`),
      'par.fanions',
      'par.fanions.tous',
      'par.consigne.construis',
      'par.consigne.appelle',
      'par.consigne.ponton',
      'par.consigne.chaque',
      'par.consigne.combien',
      ...oneToTen.map((n) => `par.fois.${n}`),
      ...oneToTen.map((n) => `par.places.${n}`),
      'par.bravo',
      'par.outil.retourne',
      'par.outil.tourne',
      'par.outil.coupe',
      'par.outil.plus',
      'par.erreur.vides',
      'par.erreur.trop',
      'par.erreur.quai',
      'par.erreur.pareilles',
      'par.erreur.planches',
      'par.erreur.places',
      'par.regarde',
      'par.comptons',
      'par.il-en-faut',
      'par.a-toi',
      'par.indice',
      'par.modele',
    ]
    for (const id of required) {
      expect(ids.has(id), `clip manquant : ${id}`).toBe(true)
    }
    // Aucune phrase enregistrée pour rien.
    expect(ids.size).toBe(required.length)
  })
})
