import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CorpusEntry } from '@/engine/types'

// ============================================================
// Canal voix : UNE seule voix à la fois, quoi que fassent les jeux.
// Howler est remplacé par un double pilotable (chargement, fin,
// erreur) ; le manifest est servi par un fetch simulé.
// ============================================================

type Handler = () => void

class FakeHowl {
  static all: FakeHowl[] = []
  /** false = les prochains clips restent « en chargement » jusqu'à finishLoad(). */
  static loadInstantly = true
  /**
   * true = sortie audio pas encore prête (avant le premier geste, ou au retour
   * d'une interruption sur iOS) : play() attend son réveil et, d'ici là,
   * stop() est remis à plus tard.
   */
  static asleep = false

  readonly id: string
  isPlaying = false
  plays = 0
  /** Nombre de fois où la lecture est réellement partie (où le clip s'est entendu). */
  starts = 0
  /** Durée du clip et position de lecture, en secondes. */
  length = 2
  position = 0
  private loaded = FakeHowl.loadInstantly
  /** Lecture demandée pendant la veille : elle partira au réveil. */
  private waitingToPlay = false
  /** stop() reçu pendant cette attente : appliqué seulement une fois la lecture partie. */
  private stopDeferred = false
  private readonly handlers = new Map<string, Set<Handler>>()

  constructor(opts: { src: string[] }) {
    this.id = (opts.src[0] ?? '').replace(/^.*\/audio\//, '').replace(/\.mp3$/, '')
    FakeHowl.all.push(this)
  }

  on(event: string, fn: Handler): this {
    const set = this.handlers.get(event) ?? new Set<Handler>()
    set.add(fn)
    this.handlers.set(event, set)
    return this
  }

  once(event: string, fn: Handler): this {
    return this.on(event, fn)
  }

  off(event: string, fn: Handler): this {
    this.handlers.get(event)?.delete(fn)
    return this
  }

  state(): 'loading' | 'loaded' {
    return this.loaded ? 'loaded' : 'loading'
  }

  play(): number {
    this.plays += 1
    if (FakeHowl.asleep) this.waitingToPlay = true
    else this.begin()
    return 1
  }

  stop(): this {
    if (this.waitingToPlay) this.stopDeferred = true
    else this.isPlaying = false
    return this
  }

  unload(): void {
    this.isPlaying = false
    this.waitingToPlay = false
    this.stopDeferred = false
  }

  playing(): boolean {
    return this.isPlaying
  }

  duration(): number {
    return this.length
  }

  seek(): number {
    return this.position
  }

  private emit(event: string): void {
    for (const fn of [...(this.handlers.get(event) ?? [])]) fn()
  }

  private begin(): void {
    this.isPlaying = true
    this.starts += 1
    this.emit('play')
  }

  private wake(): void {
    if (!this.waitingToPlay) return
    this.waitingToPlay = false
    this.begin()
    if (this.stopDeferred) {
      // L'arrêt remis à plus tard tombe maintenant : coupé net, sans 'end'.
      this.stopDeferred = false
      this.isPlaying = false
    }
  }

  // ----- pilotage depuis les tests -----

  finishLoad(): void {
    this.loaded = true
    this.emit('load')
  }

  failLoad(): void {
    this.emit('loaderror')
  }

  /** La sortie audio se réveille : les lectures en attente partent. */
  static wake(): void {
    FakeHowl.asleep = false
    for (const h of FakeHowl.all) h.wake()
  }

  /**
   * Fin naturelle telle que Howler la vit : la lecture s'arrête et la position
   * revient à zéro un instant AVANT que l'événement 'end' soit distribué.
   */
  reachEnd(): void {
    this.isPlaying = false
    this.position = 0
  }

  /** Le clip arrive à sa fin naturelle, événement 'end' compris. */
  end(): void {
    this.reachEnd()
    this.emit('end')
  }
}

/** Le Howler global : réglages et contexte audio des voix. */
const fakeHowler: {
  autoSuspend: boolean
  ctx: { state: string; resume: () => Promise<void> } | null
} = { autoSuspend: true, ctx: null }

vi.mock('howler', () => ({ Howl: FakeHowl, Howler: fakeHowler }))

const MANIFEST_IDS = ['a', 'b', 'c', 'd', 'e', 'casse']

/**
 * Manifest avec mesures, comme l'écrit scripts/generate-audio.py :
 * durée de chaque clip et, s'il a plusieurs phrases, fin de la première.
 */
const MEASURED_MANIFEST = {
  ids: [...MANIFEST_IDS, 'court', 'deux-phrases', 'gloup', 'longue-phrase', 'coupe-tardive'],
  ms: {
    court: 900,
    'deux-phrases': 3200,
    gloup: 2400,
    'longue-phrase': 4400,
    'coupe-tardive': 5000,
    casse: 800,
  },
  cut: { 'deux-phrases': 800, gloup: 650, 'coupe-tardive': 2600 },
}

let manifestBody: unknown = { ids: MANIFEST_IDS }

const E = (id: string, text = id): CorpusEntry => ({ id, text })

/** Laisse passer les micro-tâches (manifest, enchaînements de promesses). */
const flush = async (): Promise<void> => {
  for (let i = 0; i < 50; i++) await Promise.resolve()
}

const playing = (): string[] => FakeHowl.all.filter((h) => h.isPlaying).map((h) => h.id)
/** Le Howl le plus récent de ce clip (un clip évincé est recréé). */
const howl = (id: string): FakeHowl => {
  const found = FakeHowl.all.filter((h) => h.id === id).pop()
  if (!found) throw new Error(`clip ${id} jamais créé`)
  return found
}

/** Suit l'état d'une promesse sans l'attendre. */
function track(p: Promise<void>): { settled: boolean } {
  const state = { settled: false }
  void p.then(() => {
    state.settled = true
  })
  return state
}

async function loadAudio(): Promise<typeof import('@/engine/audio')> {
  return import('@/engine/audio')
}

beforeEach(() => {
  vi.resetModules()
  FakeHowl.all = []
  FakeHowl.loadInstantly = true
  FakeHowl.asleep = false
  fakeHowler.autoSuspend = true
  fakeHowler.ctx = null
  manifestBody = { ids: MANIFEST_IDS }
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => manifestBody })),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('say — une seule voix à la fois', () => {
  it('deux say() dans le même instant : seule la dernière voix parle', async () => {
    const { say } = await loadAudio()
    const first = track(say(E('a')))
    const second = track(say(E('b')))
    await flush()

    expect(playing()).toEqual(['b'])
    expect(FakeHowl.all.some((h) => h.id === 'a')).toBe(false)
    expect(first.settled).toBe(true)
    expect(second.settled).toBe(false)

    howl('b').end()
    await flush()
    expect(second.settled).toBe(true)
    expect(playing()).toEqual([])
  })

  it('interrupt (défaut) coupe la voix en cours et libère sa promesse', async () => {
    const { say } = await loadAudio()
    const first = track(say(E('a')))
    await flush()
    expect(playing()).toEqual(['a'])

    void say(E('b'))
    await flush()
    expect(playing()).toEqual(['b'])
    expect(first.settled).toBe(true)
  })

  it('interrupt: false attend la fin de la voix en cours', async () => {
    const { say } = await loadAudio()
    void say(E('a'))
    const queued = track(say(E('b'), { interrupt: false }))
    await flush()
    expect(playing()).toEqual(['a'])
    expect(queued.settled).toBe(false)

    howl('a').end()
    await flush()
    expect(playing()).toEqual(['b'])

    howl('b').end()
    await flush()
    expect(queued.settled).toBe(true)
  })

  it('la file respecte l’ordre des demandes', async () => {
    const { say } = await loadAudio()
    const order: string[] = []
    void say(E('a')).then(() => order.push('a'))
    void say(E('b'), { interrupt: false }).then(() => order.push('b'))
    void say(E('c'), { interrupt: false }).then(() => order.push('c'))
    await flush()

    for (const id of ['a', 'b', 'c']) {
      expect(playing()).toEqual([id])
      howl(id).end()
      await flush()
    }
    expect(order).toEqual(['a', 'b', 'c'])
  })

  it('un say() interruptif vide aussi la file en attente', async () => {
    const { say } = await loadAudio()
    void say(E('a'))
    const queued = track(say(E('b'), { interrupt: false }))
    await flush()

    void say(E('c'))
    await flush()
    expect(playing()).toEqual(['c'])
    expect(queued.settled).toBe(true)

    howl('c').end()
    await flush()
    expect(playing()).toEqual([])
    expect(FakeHowl.all.some((h) => h.id === 'b')).toBe(false)
  })

  it('manifest déjà chargé : la voix part dans l’instant même de say()', async () => {
    const { say, speechState } = await loadAudio()
    void say(E('a'))
    await flush()
    howl('a').end()
    await flush()

    void say(E('b'))
    expect(playing()).toEqual(['b'])
    expect(speechState().remaining).toBe(2000)

    void say(E('c'))
    expect(playing()).toEqual(['c'])
  })

  it('taps en rafale : la file ne garde que les 3 dernières demandes', async () => {
    const { say } = await loadAudio()
    void say(E('a'))
    const oldest = track(say(E('b'), { interrupt: false }))
    void say(E('c'), { interrupt: false })
    void say(E('d'), { interrupt: false })
    void say(E('e'), { interrupt: false })
    await flush()
    expect(oldest.settled).toBe(true)

    const heard: string[] = []
    for (let i = 0; i < 4; i++) {
      const [id] = playing()
      if (!id) break
      heard.push(id)
      howl(id).end()
      await flush()
    }
    expect(heard).toEqual(['a', 'c', 'd', 'e'])
  })
})

describe('say — phrase de réussite brève', () => {
  beforeEach(() => {
    manifestBody = MEASURED_MANIFEST
  })

  it('un clip d’une seule phrase courte est dit en entier', async () => {
    vi.useFakeTimers()
    try {
      const { say, speechState } = await loadAudio()
      const line = track(say(E('court'), { brief: true }))
      await flush()
      expect(playing()).toEqual(['court'])

      vi.advanceTimersByTime(5000)
      expect(playing()).toEqual(['court'])
      howl('court').end()
      await flush()
      expect(line.settled).toBe(true)
      expect(speechState().sinceEnd).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('un clip de deux phrases s’arrête à la fin de la première', async () => {
    vi.useFakeTimers()
    try {
      const { say, speechState } = await loadAudio()
      const line = track(say(E('deux-phrases'), { brief: true }))
      await flush()
      expect(playing()).toEqual(['deux-phrases'])
      expect(speechState().remaining).toBe(800)

      howl('deux-phrases').position = 0.5
      expect(speechState().remaining).toBe(300)
      vi.advanceTimersByTime(799)
      expect(playing()).toEqual(['deux-phrases'])

      howl('deux-phrases').position = 0.8
      vi.advanceTimersByTime(1)
      await flush()
      expect(playing()).toEqual([])
      expect(line.settled).toBe(true)
      // La première phrase est allée au bout : elle compte comme entendue.
      expect(speechState()).toEqual({ remaining: 0, elapsed: 0, sinceEnd: 0 })
    } finally {
      vi.useRealTimers()
    }
  })

  it('même court, un clip de deux phrases n’en dit que la première', async () => {
    vi.useFakeTimers()
    try {
      const { say, speechState } = await loadAudio()
      void say(E('gloup'), { brief: true })
      await flush()
      expect(speechState().remaining).toBe(650)

      howl('gloup').position = 0.65
      vi.advanceTimersByTime(650)
      expect(playing()).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  it('la coupe suit la lecture réelle, pas l’horloge', async () => {
    vi.useFakeTimers()
    try {
      const { say } = await loadAudio()
      void say(E('deux-phrases'), { brief: true })
      await flush()

      // La lecture a démarré en retard : à l'échéance, il reste 300 ms de phrase.
      howl('deux-phrases').position = 0.5
      vi.advanceTimersByTime(800)
      expect(playing()).toEqual(['deux-phrases'])

      howl('deux-phrases').position = 0.8
      vi.advanceTimersByTime(300)
      expect(playing()).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  it('une phrase trop longue n’est pas dite : la promesse résout aussitôt', async () => {
    const { say, speechState } = await loadAudio()
    void say(E('a'))
    await flush()
    expect(playing()).toEqual(['a'])

    for (const id of ['longue-phrase', 'coupe-tardive']) {
      const line = track(say(E(id), { brief: true }))
      await flush()
      expect(line.settled).toBe(true)
      expect(FakeHowl.all.some((h) => h.id === id)).toBe(false)
    }
    // La voix d'avant est coupée, et rien n'a été « entendu ».
    expect(playing()).toEqual([])
    expect(speechState()).toEqual({ remaining: 0, elapsed: 0, sinceEnd: Infinity })
  })

  it('sans durée connue ni clip, rien n’est dit — jamais le TTS', async () => {
    const speak = vi.fn()
    vi.stubGlobal('window', { speechSynthesis: { speak } })
    const { say } = await loadAudio()
    for (const id of ['a', 'absent']) {
      const line = track(say(E(id, 'Un long texte de félicitation'), { brief: true }))
      await flush()
      expect(line.settled).toBe(true)
    }
    expect(FakeHowl.all).toEqual([])
    expect(speak).not.toHaveBeenCalled()
  })

  it('un clip bref cassé ne bascule pas sur le TTS', async () => {
    const speak = vi.fn()
    vi.stubGlobal('window', { speechSynthesis: { speak } })
    FakeHowl.loadInstantly = false
    const { say, speechState } = await loadAudio()
    const line = track(say(E('casse', 'Texte de secours'), { brief: true }))
    await flush()

    howl('casse').failLoad()
    await flush()
    expect(line.settled).toBe(true)
    expect(speak).not.toHaveBeenCalled()
    expect(speechState().sinceEnd).toBe(Infinity)
  })

  it('interrompue, la phrase brève ne coupe pas la voix suivante', async () => {
    vi.useFakeTimers()
    try {
      const { say } = await loadAudio()
      void say(E('deux-phrases'), { brief: true })
      await flush()

      // Le même clip, redemandé en entier (consigne réécoutée, par exemple).
      void say(E('deux-phrases'))
      await flush()
      howl('deux-phrases').position = 1.5
      vi.advanceTimersByTime(5000)
      expect(playing()).toEqual(['deux-phrases'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('pendant le chargement du clip, remaining annonce déjà ce qui sera dit', async () => {
    FakeHowl.loadInstantly = false
    const { say, speechState } = await loadAudio()
    void say(E('deux-phrases'), { brief: true })
    await flush()
    expect(playing()).toEqual([])
    expect(speechState().remaining).toBe(800)

    void say(E('court'))
    await flush()
    expect(speechState().remaining).toBe(900)
  })
})

describe('stopSpeech', () => {
  it('coupe la voix, vide la file et libère toutes les promesses', async () => {
    const { say, stopSpeech, speechState } = await loadAudio()
    const first = track(say(E('a')))
    const queued = track(say(E('b'), { interrupt: false }))
    await flush()
    expect(speechState().remaining).toBeGreaterThan(0)

    stopSpeech()
    await flush()
    expect(playing()).toEqual([])
    expect(first.settled).toBe(true)
    expect(queued.settled).toBe(true)
    expect(speechState().remaining).toBe(0)
  })

  it('appelé avant le chargement du manifest : rien ne démarre ensuite', async () => {
    const { say, stopSpeech } = await loadAudio()
    const first = track(say(E('a')))
    stopSpeech()
    await flush()
    expect(playing()).toEqual([])
    expect(FakeHowl.all).toEqual([])
    expect(first.settled).toBe(true)
  })

  it('un clip interrompu pendant son chargement ne s’entend jamais', async () => {
    FakeHowl.loadInstantly = false
    const { say, stopSpeech } = await loadAudio()
    const first = track(say(E('a')))
    await flush()
    expect(playing()).toEqual([])

    stopSpeech()
    howl('a').finishLoad()
    await flush()
    expect(howl('a').plays).toBe(0)
    expect(first.settled).toBe(true)
  })

  it('un clip encore en chargement démarre dès qu’il est prêt', async () => {
    FakeHowl.loadInstantly = false
    const { say } = await loadAudio()
    void say(E('a'))
    await flush()
    expect(playing()).toEqual([])

    howl('a').finishLoad()
    expect(playing()).toEqual(['a'])
  })
})

describe('speechState', () => {
  it('remaining donne le temps de clip restant, 0 quand le canal est libre', async () => {
    const { say, speechState } = await loadAudio()
    expect(speechState()).toEqual({ remaining: 0, elapsed: 0, sinceEnd: Infinity })

    void say(E('a'))
    await flush()
    howl('a').position = 0.5
    expect(speechState().remaining).toBe(1500)

    // Jamais 0 tant que la voix occupe le canal, même en toute fin de clip.
    howl('a').position = 2
    expect(speechState().remaining).toBeGreaterThan(0)

    howl('a').end()
    await flush()
    expect(speechState().remaining).toBe(0)
  })

  it('fin de clip pas encore annoncée par Howler : remaining ne repart pas de la durée entière', async () => {
    const { say, speechState } = await loadAudio()
    void say(E('a'))
    await flush()
    howl('a').position = 1.5
    expect(speechState().remaining).toBe(500)

    howl('a').reachEnd()
    expect(speechState().remaining).toBe(1)

    howl('a').end()
    await flush()
    expect(speechState().remaining).toBe(0)
  })

  it('remaining est inconnu (Infinity) tant qu’un clip charge ou qu’une file attend', async () => {
    FakeHowl.loadInstantly = false
    const { say, speechState } = await loadAudio()
    void say(E('a'))
    await flush()
    expect(speechState().remaining).toBe(Infinity)

    howl('a').finishLoad()
    expect(speechState().remaining).toBe(2000)

    void say(E('b'), { interrupt: false })
    expect(speechState().remaining).toBe(Infinity)
  })

  it('elapsed repart de zéro à chaque nouvel énoncé', async () => {
    vi.useFakeTimers()
    try {
      const { say, speechState } = await loadAudio()
      void say(E('a'))
      await flush()
      vi.advanceTimersByTime(1200)
      expect(speechState().elapsed).toBe(1200)

      void say(E('b'))
      await flush()
      expect(speechState().elapsed).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('sinceEnd ne compte que les phrases allées au bout', async () => {
    const { say, stopSpeech, speechState } = await loadAudio()
    void say(E('a'))
    await flush()
    stopSpeech()
    await flush()
    expect(speechState().sinceEnd).toBe(Infinity)

    void say(E('b'))
    await flush()
    howl('b').end()
    await flush()
    expect(speechState().sinceEnd).toBeLessThan(1000)
  })
})

describe('sortie audio gardée éveillée', () => {
  it('la mise en veille automatique de Howler (30 s sans voix) est coupée', async () => {
    await loadAudio()
    expect(fakeHowler.autoSuspend).toBe(false)
  })

  it('suspendue par le navigateur, elle est réveillée à la voix suivante', async () => {
    const resume = vi.fn(async () => undefined)
    fakeHowler.ctx = { state: 'suspended', resume }
    const { say } = await loadAudio()
    void say(E('a'))
    await flush()
    expect(resume).toHaveBeenCalledTimes(1)
    expect(playing()).toEqual(['a'])
  })

  it('déjà active, on n’y touche pas', async () => {
    const resume = vi.fn(async () => undefined)
    fakeHowler.ctx = { state: 'running', resume }
    const { say } = await loadAudio()
    void say(E('a'))
    await flush()
    expect(resume).not.toHaveBeenCalled()
  })
})

describe('sortie audio pas encore prête', () => {
  beforeEach(() => {
    FakeHowl.asleep = true
  })

  it('remaining annonce toute la phrase tant que la voix n’est pas partie', async () => {
    const { say, speechState } = await loadAudio()
    void say(E('a'))
    await flush()
    expect(playing()).toEqual([])
    expect(speechState().remaining).toBe(2000)

    FakeHowl.wake()
    expect(playing()).toEqual(['a'])
    howl('a').position = 0.5
    expect(speechState().remaining).toBe(1500)
  })

  it('la même phrase redemandée pendant le réveil s’entend quand même', async () => {
    const { say, speechState } = await loadAudio()
    const first = track(say(E('a')))
    await flush()
    const second = track(say(E('a')))
    await flush()
    expect(first.settled).toBe(true)

    FakeHowl.wake()
    await flush()
    expect(playing()).toEqual(['a'])
    expect(second.settled).toBe(false)

    howl('a').end()
    await flush()
    expect(second.settled).toBe(true)
    expect(speechState().remaining).toBe(0)
  })

  it('une voix interrompue pendant le réveil ne s’entend jamais', async () => {
    const { say } = await loadAudio()
    void say(E('a'))
    await flush()
    const interrupted = howl('a')
    void say(E('b'))
    await flush()

    FakeHowl.wake()
    await flush()
    expect(playing()).toEqual(['b'])
    expect(interrupted.starts).toBe(0)
  })
})

describe('fallback TTS', () => {
  interface FakeUtterance {
    text: string
    onend: (() => void) | null
    onerror: (() => void) | null
  }

  function stubTts(): { spoken: FakeUtterance[]; cancel: ReturnType<typeof vi.fn> } {
    const spoken: FakeUtterance[] = []
    const cancel = vi.fn()
    class Utter implements FakeUtterance {
      onend: (() => void) | null = null
      onerror: (() => void) | null = null
      lang = ''
      rate = 1
      voice: unknown = null
      constructor(public text: string) {}
    }
    vi.stubGlobal('SpeechSynthesisUtterance', Utter)
    vi.stubGlobal('window', {
      speechSynthesis: {
        speak: (u: FakeUtterance) => spoken.push(u),
        cancel,
        resume: () => undefined,
        getVoices: () => [],
        addEventListener: () => undefined,
      },
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
      clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t),
    })
    return { spoken, cancel }
  }

  it('sans clip dans le manifest, le texte est lu en TTS à son tour', async () => {
    const tts = stubTts()
    const { say } = await loadAudio()
    void say(E('a'))
    const fallback = track(say(E('absent', 'Bonjour'), { interrupt: false }))
    await flush()
    expect(playing()).toEqual(['a'])
    expect(tts.spoken).toEqual([])

    howl('a').end()
    await flush()
    expect(tts.spoken.map((u) => u.text)).toEqual(['Bonjour'])
    expect(fallback.settled).toBe(false)

    tts.spoken[0]?.onend?.()
    await flush()
    expect(fallback.settled).toBe(true)
  })

  it('un clip cassé bascule sur le TTS', async () => {
    const tts = stubTts()
    FakeHowl.loadInstantly = false
    const { say } = await loadAudio()
    void say(E('casse', 'Texte de secours'))
    await flush()

    howl('casse').failLoad()
    await flush()
    expect(tts.spoken.map((u) => u.text)).toEqual(['Texte de secours'])
    tts.spoken[0]?.onend?.()
  })

  it('un clip cassé déjà interrompu ne déclenche pas le TTS', async () => {
    const tts = stubTts()
    FakeHowl.loadInstantly = false
    const { say } = await loadAudio()
    void say(E('casse', 'Texte de secours'))
    await flush()
    void say(E('a'))
    await flush()

    howl('casse').failLoad()
    await flush()
    expect(tts.spoken).toEqual([])
  })

  it('stopSpeech coupe le TTS en cours', async () => {
    const tts = stubTts()
    const { say, stopSpeech, speechState } = await loadAudio()
    const spoken = track(say(E('absent', 'Bonjour')))
    await flush()
    expect(tts.spoken).toHaveLength(1)
    expect(speechState().remaining).toBe(Infinity)

    stopSpeech()
    await flush()
    expect(tts.cancel).toHaveBeenCalled()
    expect(spoken.settled).toBe(true)
  })
})
