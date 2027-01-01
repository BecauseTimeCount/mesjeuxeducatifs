import { describe, expect, it } from 'vitest'
import { SKILLS_BY_ID } from '@/content/skill-map'
import { GAMES_BY_ID } from '@/games.manifest'
import manifest from '../../../public/audio/manifest.json'
import corpus from './corpus.json'
import { KEYBOARD, NUMBERS, TIER_SKILLS, WORDS } from './logic'

describe('rue-des-nombres — module', () => {
  it('exporte un composant React par défaut', async () => {
    const mod = await import('./index')
    expect(typeof mod.default).toBe('function')
  })

  it('ses compétences sont dans le manifest et la carte', () => {
    expect(GAMES_BY_ID.get('rue-des-nombres')?.skills).toEqual([...TIER_SKILLS])
    for (const id of TIER_SKILLS) expect(SKILLS_BY_ID.has(id)).toBe(true)
  })

  it('le corpus a exactement les phrases du jeu', () => {
    const required = [
      'rdn.intro',
      'rdn.rue.finie',
      'rdn.niveau.0',
      'rdn.niveau.1',
      'rdn.niveau.2',
      'rdn.verrouille',
      'rdn.consigne.regarde',
      'rdn.consigne.cache',
      'rdn.consigne.morceaux',
      'rdn.consigne.manque',
      'rdn.consigne.ecris',
      'rdn.revise',
      'rdn.erreur.oreille',
      'rdn.erreur.regarde',
      'rdn.complete',
      'rdn.modele',
      ...NUMBERS.map((n) => `rdn.secret.${n}`),
    ]
    expect(corpus.entries.map((e) => e.id).sort()).toEqual(required.sort())
  })

  it('tout ce que le jeu fait dire a un clip, y compris les voix empruntées aux autres jeux', () => {
    const clips = new Set(manifest.ids)
    const spoken = [
      ...corpus.entries.map((e) => e.id),
      ...NUMBERS.map((n) => `nombre.${n}`),
      ...KEYBOARD.map((l) => `chl.lettre.${l}`),
      ...WORDS.flatMap((w) => w.pieces.flatMap((p) => p.sound ?? [])),
    ]
    for (const id of spoken) expect(clips.has(id), `clip manquant : ${id}`).toBe(true)
  })
})
