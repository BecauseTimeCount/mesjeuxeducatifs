// ============================================================
// Difficulté adaptative — un Tuner par partie.
// 3 réussites consécutives → niveau +1 ('up', plafonné à max).
// 2 échecs consécutifs → niveau -1 ('down', plancher à min).
// Sinon 'same'. Les compteurs repartent à zéro après chaque
// changement (ou tentative de changement aux bornes).
// D'une partie à l'autre, resumeTuner() repart du niveau atteint
// (et non du plus facile) : voir le bas du fichier.
// ============================================================

import { getActiveProfileId, pget, pset } from '@/engine/storage'

const WINS_TO_LEVEL_UP = 3
const FAILS_TO_LEVEL_DOWN = 2

export class Tuner {
  private readonly min: number
  private readonly max: number
  private readonly start: number
  private current: number
  private wins = 0
  private fails = 0

  constructor(opts: { min: number; max: number; start?: number }) {
    this.min = opts.min
    this.max = opts.max
    this.start = opts.start ?? opts.min
    this.current = this.start
  }

  get level(): number {
    return this.current
  }

  onResult(ok: boolean): 'up' | 'down' | 'same' {
    if (ok) {
      this.fails = 0
      this.wins += 1
      if (this.wins >= WINS_TO_LEVEL_UP) {
        this.wins = 0
        if (this.current < this.max) {
          this.current += 1
          return 'up'
        }
      }
      return 'same'
    }

    this.wins = 0
    this.fails += 1
    if (this.fails >= FAILS_TO_LEVEL_DOWN) {
      this.fails = 0
      if (this.current > this.min) {
        this.current -= 1
        return 'down'
      }
    }
    return 'same'
  }

  reset(): void {
    this.current = this.start
    this.wins = 0
    this.fails = 0
  }
}

// ---------- Reprise du niveau d'une partie à l'autre ----------
//
// Stocké sous pget/pset('tuner') : { '<gameId>:<palier>': niveau }.
// Une copie en mémoire, chargée par loadTunerLevels(), garde
// resumeTuner() synchrone (le startRun des jeux l'est aussi).

type TunerLevels = Record<string, number>

const STORAGE_KEY = 'tuner'

/** Niveaux connus, tous profils confondus : `<profileId>:<clé>` → niveau. */
const known = new Map<string, number>()

function profilePrefix(): string {
  return `${getActiveProfileId() ?? 'anon'}:`
}

/** Charge en mémoire les niveaux du profil actif (App, à chaque changement de profil). */
export async function loadTunerLevels(): Promise<void> {
  const prefix = profilePrefix()
  const stored = (await pget<TunerLevels>(STORAGE_KEY)) ?? {}
  for (const [key, level] of Object.entries(stored)) known.set(prefix + key, level)
}

async function persistLevel(key: string, level: number): Promise<void> {
  const stored = (await pget<TunerLevels>(STORAGE_KEY)) ?? {}
  await pset(STORAGE_KEY, { ...stored, [key]: level })
}

/** Tuner qui retient chaque changement de niveau sous sa clé. */
class ResumedTuner extends Tuner {
  private readonly key: string

  constructor(key: string, opts: { min: number; max: number; start?: number }) {
    super(opts)
    this.key = key
  }

  override onResult(ok: boolean): 'up' | 'down' | 'same' {
    const outcome = super.onResult(ok)
    if (outcome !== 'same') {
      known.set(profilePrefix() + this.key, this.level)
      void persistLevel(this.key, this.level)
    }
    return outcome
  }
}

/**
 * Tuner d'une partie qui REPREND au niveau atteint la fois précédente par le
 * profil actif, au lieu de repartir du plus facile. `key` identifie la
 * progression : `<gameId>:<palier>`. Sans souvenir (première partie, niveaux
 * pas encore chargés) : `start ?? min`. Le souvenir est borné à [min, max].
 */
export function resumeTuner(
  key: string,
  opts: { min: number; max: number; start?: number },
): Tuner {
  const level = known.get(profilePrefix() + key)
  const start = level === undefined ? opts.start : Math.min(opts.max, Math.max(opts.min, level))
  return new ResumedTuner(key, { ...opts, start })
}
