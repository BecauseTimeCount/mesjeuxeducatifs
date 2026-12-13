// ============================================================
// Moteur audio : SFX synthétisés (Web Audio), voix pré-générées
// (Howler + public/audio/manifest.json) et fallback TTS fr-FR.
// Robustesse mobile : unlockAudio() au premier geste (iOS/Android),
// reprise de contexte suspendu, amorce speechSynthesis dans le geste.
// ============================================================

import { Howl, Howler } from 'howler'
import type { CorpusEntry, SfxName } from '@/engine/types'

declare global {
  interface Window {
    /** Vieux Safari/WebKit : AudioContext préfixé */
    webkitAudioContext?: typeof AudioContext
  }
}

// ------------------------------------------------------------
// Contexte Web Audio (SFX)
// ------------------------------------------------------------

let ctx: AudioContext | null = null
let unlocked = false

function ensureContext(): AudioContext | null {
  if (ctx) return ctx
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext ?? window.webkitAudioContext
  if (!Ctor) return null
  try {
    ctx = new Ctor()
  } catch {
    ctx = null
  }
  return ctx
}

/**
 * À appeler au premier pointerdown (GameShell s'en charge).
 * Idempotent : crée/reprend l'AudioContext, joue un buffer silencieux
 * (déverrouille la sortie iOS) et amorce speechSynthesis dans le geste.
 */
export function unlockAudio(): void {
  const c = ensureContext()
  if (c && c.state === 'suspended') {
    void c.resume().catch(() => undefined)
  }
  if (unlocked) return
  unlocked = true
  if (c) {
    try {
      // Buffer silencieux d'1 échantillon : déverrouille la sortie audio iOS.
      const buffer = c.createBuffer(1, 1, 22050)
      const source = c.createBufferSource()
      source.buffer = buffer
      source.connect(c.destination)
      source.start(0)
    } catch {
      // tant pis, resume() suffira sur la plupart des appareils
    }
  }
  if (hasTts()) {
    try {
      // Amorce le TTS pendant le geste utilisateur (exigence iOS).
      const primer = new SpeechSynthesisUtterance(' ')
      primer.volume = 0
      window.speechSynthesis.speak(primer)
    } catch {
      // best effort
    }
    ensureVoices()
  }
}

// ------------------------------------------------------------
// SFX synthétisés — recettes oscillateur + enveloppe exponentielle
// ------------------------------------------------------------

/** Note simple : attaque 15 ms (anti-clic) puis décroissance exponentielle. */
function tone(
  c: AudioContext,
  freq: number,
  start: number,
  dur: number,
  vol: number,
  type: OscillatorType = 'sine',
): void {
  const osc = c.createOscillator()
  const gain = c.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, start)
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(vol, start + 0.015)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur)
  osc.connect(gain)
  gain.connect(c.destination)
  osc.start(start)
  osc.stop(start + dur + 0.05)
}

/** Glissando de fréquence (pop montant, slide descendant…). */
function glide(
  c: AudioContext,
  from: number,
  to: number,
  start: number,
  dur: number,
  vol: number,
): void {
  const osc = c.createOscillator()
  const gain = c.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(from, start)
  osc.frequency.exponentialRampToValueAtTime(to, start + dur)
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(vol, start + 0.015)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur + 0.03)
  osc.connect(gain)
  gain.connect(c.destination)
  osc.start(start)
  osc.stop(start + dur + 0.08)
}

/** Souffle filtré (recette V1) : dent de scie + passe-bas qui s'ouvrent. */
function whoosh(c: AudioContext, start: number): void {
  const osc = c.createOscillator()
  const gain = c.createGain()
  const filter = c.createBiquadFilter()
  osc.type = 'sawtooth'
  osc.frequency.setValueAtTime(200, start)
  osc.frequency.exponentialRampToValueAtTime(800, start + 0.3)
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(500, start)
  filter.frequency.exponentialRampToValueAtTime(2000, start + 0.3)
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.4)
  osc.connect(filter)
  filter.connect(gain)
  gain.connect(c.destination)
  osc.start(start)
  osc.stop(start + 0.45)
}

/** Joue un effet sonore court. Sans coût si l'audio n'est pas disponible. */
export function sfx(name: SfxName): void {
  const c = ensureContext()
  if (!c) return
  if (c.state === 'suspended') {
    void c.resume().catch(() => undefined)
  }
  const t = c.currentTime
  switch (name) {
    case 'tap':
      // Petit toc doux et neutre
      tone(c, 620, t, 0.07, 0.18)
      break
    case 'correct':
      // Arpège majeur montant, joyeux : do5 mi5 sol5 do6
      tone(c, 523.25, t, 0.16, 0.28, 'triangle')
      tone(c, 659.25, t + 0.09, 0.16, 0.28, 'triangle')
      tone(c, 783.99, t + 0.18, 0.18, 0.28, 'triangle')
      tone(c, 1046.5, t + 0.27, 0.32, 0.24, 'triangle')
      break
    case 'wrong':
      // Double note descendante DOUCE (sol4 → mib4) — jamais punitive
      tone(c, 392.0, t, 0.2, 0.12)
      tone(c, 311.13, t + 0.16, 0.32, 0.1)
      break
    case 'levelup':
      // Montée éclatante : do5 mi5 sol5 puis do6 tenu
      tone(c, 523.25, t, 0.12, 0.3, 'triangle')
      tone(c, 659.25, t + 0.1, 0.12, 0.3, 'triangle')
      tone(c, 783.99, t + 0.2, 0.12, 0.3, 'triangle')
      tone(c, 1046.5, t + 0.3, 0.42, 0.34, 'triangle')
      break
    case 'whoosh':
      whoosh(c, t)
      break
    case 'coin':
      // Ding métallique bref : si5 puis mi6 qui résonne + harmonique
      tone(c, 987.77, t, 0.09, 0.12, 'square')
      tone(c, 1318.51, t + 0.08, 0.32, 0.1, 'square')
      tone(c, 2637.02, t + 0.08, 0.18, 0.05)
      break
    case 'pop':
      // Bulle qui éclate : mini-glissando montant
      glide(c, 420, 900, t, 0.09, 0.26)
      break
    case 'slide':
      // Glissement doux descendant
      glide(c, 540, 320, t, 0.22, 0.14)
      break
    case 'fanfare':
      // Petite fanfare 5 notes : sol4 do5 mi5 sol5, do6 final en accord
      tone(c, 392.0, t, 0.12, 0.26, 'triangle')
      tone(c, 523.25, t + 0.13, 0.12, 0.26, 'triangle')
      tone(c, 659.25, t + 0.26, 0.12, 0.26, 'triangle')
      tone(c, 783.99, t + 0.39, 0.16, 0.28, 'triangle')
      tone(c, 1046.5, t + 0.56, 0.5, 0.3, 'triangle')
      tone(c, 659.25, t + 0.56, 0.5, 0.16, 'triangle')
      break
    case 'magic':
      // Scintillement montant (pentatonique) + étincelle finale
      tone(c, 783.99, t, 0.16, 0.14)
      tone(c, 987.77, t + 0.055, 0.16, 0.14)
      tone(c, 1174.66, t + 0.11, 0.16, 0.14)
      tone(c, 1567.98, t + 0.165, 0.16, 0.14)
      tone(c, 1975.53, t + 0.22, 0.16, 0.14)
      tone(c, 2637.02, t + 0.3, 0.4, 0.08)
      break
  }
}

// ------------------------------------------------------------
// Manifest des clips pré-générés (public/audio/manifest.json)
// ------------------------------------------------------------

/** Ce que le manifest sait d'un clip avant même de le charger. */
interface ClipInfo {
  /** Durée du clip (ms). */
  ms?: number
  /** Fin de sa première phrase (ms), quand il en contient plusieurs. */
  cut?: number
}

type Manifest = Map<string, ClipInfo>

function numberAt(source: unknown, key: string): number | undefined {
  if (source === null || typeof source !== 'object') return undefined
  const value: unknown = (source as Record<string, unknown>)[key]
  return typeof value === 'number' ? value : undefined
}

function parseManifest(data: unknown): Manifest {
  let raw: unknown[] = []
  let ms: unknown
  let cut: unknown
  if (Array.isArray(data)) {
    raw = data
  } else if (data !== null && typeof data === 'object' && 'ids' in data && Array.isArray(data.ids)) {
    raw = data.ids
    if ('ms' in data) ms = data.ms
    if ('cut' in data) cut = data.cut
  }
  const manifest: Manifest = new Map()
  for (const id of raw) {
    if (typeof id === 'string') manifest.set(id, { ms: numberAt(ms, id), cut: numberAt(cut, id) })
  }
  return manifest
}

/** Le manifest une fois chargé : lisible sans attendre. */
let loadedManifest: Manifest | null = null
let manifestPromise: Promise<Manifest> | null = null

/** Charge le manifest UNE fois. Tolérant : absent/invalide → manifest vide (tout en TTS). */
function loadManifest(): Promise<Manifest> {
  manifestPromise ??= fetch(`${import.meta.env.BASE_URL}audio/manifest.json`)
    .then(async (res): Promise<Manifest> => {
      if (!res.ok) return new Map()
      const data: unknown = await res.json()
      return parseManifest(data)
    })
    .catch((): Manifest => new Map())
    .then((manifest) => {
      loadedManifest = manifest
      return manifest
    })
  return manifestPromise
}

// ------------------------------------------------------------
// Clips Howler — cache LRU (max ~30 instances décodées)
// ------------------------------------------------------------

const MAX_HOWLS = 30
const howlCache = new Map<string, Howl>()
let currentHowl: Howl | null = null

// Par défaut, Howler endort la sortie audio après 30 s sans voix : au réveil,
// la voix suivante part en retard et perd sa fin. On la garde éveillée, comme
// celle des SFX.
Howler.autoSuspend = false

/** Sortie voix suspendue par le navigateur : Howler, qui ne l'endort plus, ne la réveillerait pas. */
function wakeVoices(): void {
  const voiceCtx: AudioContext | null = Howler.ctx
  if (voiceCtx?.state === 'suspended') void voiceCtx.resume().catch(() => undefined)
}

/**
 * Un énoncé du canal voix : une demande `say()` en attente ou en cours.
 * `cancel` n'existe que pendant la lecture (clip ou TTS) : il la coupe.
 */
interface Utterance {
  entry: CorpusEntry
  /** Phrase de réussite : dite seulement si elle est brève (voir `say`). */
  brief: boolean
  /** Énoncé bref d'un clip long : la lecture s'arrête là (ms), à la fin de sa première phrase. */
  stopAt?: number
  /** Résout la promesse de say() : fin de lecture, interruption ou mise à l'écart. */
  resolve: () => void
  cancel?: () => void
  /** Millisecondes de clip restant à entendre (absent : durée inconnue). */
  remaining?: () => number
}

function clipUrl(id: string): string {
  return `${import.meta.env.BASE_URL}audio/${id}.mp3`
}

function getHowl(id: string): Howl {
  const cached = howlCache.get(id)
  if (cached) {
    // Rafraîchit l'ordre LRU (Map ordonnée par insertion)
    howlCache.delete(id)
    howlCache.set(id, cached)
    return cached
  }
  const howl = new Howl({ src: [clipUrl(id)] })
  howlCache.set(id, howl)
  if (howlCache.size > MAX_HOWLS) {
    for (const [oldId, old] of howlCache) {
      if (old !== currentHowl) {
        howlCache.delete(oldId)
        old.unload()
        break
      }
    }
  }
  return howl
}

/** Marge du minuteur de coupe : en deçà, on coupe (la pause qui suit dure ~0,5 s). */
const CUT_SLACK_MS = 15

/**
 * Joue le clip de l'énoncé ; résout à la fin (ou à l'interruption).
 * false = échec → fallback TTS. La lecture ne démarre qu'une fois le clip
 * chargé : un énoncé interrompu pendant son chargement ne s'entend jamais.
 * `knownMs` : durée annoncée par le manifest, pour savoir combien de voix
 * il reste avant même que le clip soit chargé.
 */
function playClip(u: Utterance, knownMs: number | undefined): Promise<boolean> {
  return new Promise((resolve) => {
    const id = u.entry.id
    const howl = getHowl(id)
    let started = false
    /** La lecture est réellement partie : Howler l'annonce par 'play'. */
    let begun = false
    let settled = false
    let cutTimer: ReturnType<typeof setTimeout> | undefined
    const finish = (ok: boolean): void => {
      if (settled) return
      settled = true
      clearTimeout(cutTimer)
      howl.off('load', start)
      howl.off('play', onPlay)
      howl.off('end', onEnd)
      howl.off('loaderror', onError)
      howl.off('playerror', onError)
      if (currentHowl === howl) currentHowl = null
      resolve(ok)
    }
    /** Jette le Howl : le clip sera rechargé à la prochaine demande. */
    const discard = (ok: boolean): void => {
      howlCache.delete(id)
      finish(ok)
      howl.unload()
    }
    /** Position de lecture (ms). Tant que la lecture attend, seek() ne rend pas un nombre. */
    const position = (): number => {
      const at: unknown = howl.seek()
      return typeof at === 'number' ? at * 1000 : 0
    }
    /** Énoncé bref : s'arrête à la fin de la première phrase, dans la pause qui la suit. */
    const stopAtCut = (stopAt: number): void => {
      const left = stopAt - position()
      if (left > CUT_SLACK_MS) {
        cutTimer = setTimeout(() => stopAtCut(stopAt), left)
        return
      }
      howl.stop()
      finish(true)
    }
    const start = (): void => {
      if (settled || started) return
      started = true
      wakeVoices()
      howl.play()
      if (u.stopAt !== undefined) stopAtCut(u.stopAt)
    }
    const onPlay = (): void => {
      begun = true
    }
    const onEnd = (): void => finish(true)
    // Clip cassé/introuvable : on l'évince pour permettre un nouvel essai plus tard
    const onError = (): void => discard(false)
    // Interruption volontaire : la lecture est finie, pas de fallback
    u.cancel = () => {
      if (started && !begun && !howl.playing()) {
        // Lecture pas encore partie (sortie audio pas prête : avant le premier
        // geste, au retour d'une interruption) : Howler remettrait stop() à son
        // réveil et couperait alors aussi la relecture du même clip.
        discard(true)
        return
      }
      if (started) howl.stop()
      finish(true)
    }
    u.remaining = () => {
      if (!started) return u.stopAt ?? knownMs ?? Infinity
      const total = u.stopAt ?? howl.duration() * 1000
      // Jamais 0 tant que l'énoncé occupe le canal
      if (howl.playing()) return Math.max(1, total - position())
      // Ni en lecture ni fini : la sortie audio n'est pas prête (tout reste à
      // entendre), ou le clip vient de finir et Howler va l'annoncer.
      return begun ? 1 : total
    }
    howl.on('play', onPlay)
    howl.on('end', onEnd)
    howl.on('loaderror', onError)
    howl.on('playerror', onError)
    currentHowl = howl
    if (howl.state() === 'loaded') start()
    else howl.once('load', start)
  })
}

// ------------------------------------------------------------
// Fallback TTS (speechSynthesis fr-FR)
// ------------------------------------------------------------

function hasTts(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
}

let ttsVoice: SpeechSynthesisVoice | null = null
let voicesHooked = false

function normalizeLang(lang: string): string {
  return lang.toLowerCase().replace('_', '-')
}

function refreshVoice(): void {
  const voices = window.speechSynthesis.getVoices()
  const french = voices.filter((v) => normalizeLang(v.lang).startsWith('fr'))
  if (french.length === 0) return
  const score = (v: SpeechSynthesisVoice): number =>
    (normalizeLang(v.lang).startsWith('fr-fr') ? 4 : 0) +
    (v.localService ? 2 : 0) +
    (/natural|neural|premium|enhanced|google|am[ée]lie|thomas|audrey|denise/i.test(v.name) ? 1 : 0)
  ttsVoice = [...french].sort((a, b) => score(b) - score(a))[0] ?? null
}

/** Sélectionne une voix fr de qualité ; getVoices() est asynchrone sur Chrome/Android. */
function ensureVoices(): void {
  if (voicesHooked || !hasTts()) return
  voicesHooked = true
  refreshVoice()
  try {
    window.speechSynthesis.addEventListener('voiceschanged', refreshVoice)
  } catch {
    // vieux navigateurs sans EventTarget sur speechSynthesis
  }
}

/** Lit le texte de l'énoncé en TTS ; résout à la fin (ou à l'interruption). */
function speakText(u: Utterance): Promise<void> {
  return new Promise((resolve) => {
    const text = u.entry.text
    u.remaining = undefined // durée d'une lecture TTS : inconnue
    if (!hasTts() || text.trim() === '') {
      resolve()
      return
    }
    ensureVoices()
    const synth = window.speechSynthesis
    try {
      // Chrome peut rester bloqué en "paused" après une mise en veille
      synth.resume()
    } catch {
      // best effort
    }
    const utter = new SpeechSynthesisUtterance(text)
    utter.lang = 'fr-FR'
    utter.rate = 0.85
    if (ttsVoice) utter.voice = ttsVoice
    let settled = false
    const done = (): void => {
      if (settled) return
      settled = true
      window.clearTimeout(safety)
      resolve()
    }
    utter.onend = done
    utter.onerror = done
    // Filet de sécurité : certains moteurs TTS restent muets sans événement
    const safety = window.setTimeout(done, 2000 + text.length * 200)
    u.cancel = () => {
      done()
      try {
        synth.cancel()
      } catch {
        // best effort
      }
    }
    synth.speak(utter)
  })
}

// ------------------------------------------------------------
// API voix — UN SEUL canal : jamais deux voix en même temps.
// `speaking` est l'énoncé en cours (chargement, clip ou TTS),
// `waiting` la file de ceux qui attendent leur tour.
// ------------------------------------------------------------

/** Au-delà, l'énoncé en attente le plus ancien est écarté (taps en rafale). */
const MAX_WAITING = 3

let speaking: Utterance | null = null
const waiting: Utterance[] = []
/** Instant où l'énoncé en cours a pris la parole. */
let speakingSince = 0
/** Instant où la dernière voix est allée au bout de sa phrase. */
let lastSpokenAt: number | null = null

/**
 * Durée maximale d'une phrase de réussite : au-delà, elle ferait attendre
 * l'enfant et `say(…, { brief: true })` se tait.
 */
export const BRIEF_MS = 2500

/** Fait entendre l'énoncé. false : il n'avait rien à dire (énoncé bref trop long). */
async function voice(u: Utterance, manifest: Manifest): Promise<boolean> {
  const clip = manifest.get(u.entry.id)
  if (u.brief) {
    // La première phrase du clip (le clip entier s'il n'en a qu'une) ; rien si
    // elle est trop longue. Jamais le TTS : il lirait le texte entier.
    const length = clip?.cut ?? clip?.ms
    if (clip === undefined || length === undefined || length > BRIEF_MS) return false
    u.stopAt = clip.cut
    return playClip(u, clip.ms)
  }
  if (clip) {
    const ok = await playClip(u, clip.ms)
    if (ok || speaking !== u) return true
  }
  await speakText(u)
  return true
}

function speak(u: Utterance): Promise<boolean> {
  // Manifest déjà là : la lecture part dans l'instant même de say().
  if (loadedManifest) return voice(u, loadedManifest)
  // Interrompu pendant le chargement du manifest : on ne joue rien.
  return loadManifest().then((manifest) => (speaking === u ? voice(u, manifest) : false))
}

/** Lance l'énoncé suivant de la file si le canal est libre. */
function pump(): void {
  if (speaking) return
  const next = waiting.shift()
  if (!next) return
  speaking = next
  speakingSince = performance.now()
  void speak(next)
    .catch(() => false) // une panne audio ne doit jamais bloquer le canal
    .then((heard) => {
      // Interrompu entre-temps : stopSpeech() a déjà libéré le canal.
      if (speaking !== next) return
      speaking = null
      if (heard) lastSpokenAt = performance.now()
      next.resolve()
      pump()
    })
}

/**
 * Joue le clip pré-généré `<entry.id>.mp3` s'il figure dans le manifest,
 * sinon lit `entry.text` en TTS fr-FR (rate 0.85).
 * Résout à la FIN de la lecture (ou dès qu'elle est interrompue).
 * `interrupt` (défaut true) coupe la voix en cours et vide la file ;
 * `interrupt: false` attend son tour : l'énoncé part après ceux déjà lancés.
 * `brief` (phrase de réussite, redite à chaque item) : seule la première
 * phrase du clip est dite (« Bravo ! »), si elle dure au plus BRIEF_MS ;
 * sinon rien — la promesse résout alors aussitôt et l'overlay dit son mot.
 */
export function say(
  entry: CorpusEntry,
  opts?: { interrupt?: boolean; brief?: boolean },
): Promise<void> {
  if (opts?.interrupt ?? true) stopSpeech()
  return new Promise<void>((resolve) => {
    waiting.push({ entry, brief: opts?.brief ?? false, resolve })
    if (waiting.length > MAX_WAITING) waiting.shift()?.resolve()
    pump()
  })
}

/** Stoppe immédiatement la voix en cours (clip ou TTS) et vide la file. */
export function stopSpeech(): void {
  const dropped = waiting.splice(0)
  const current = speaking
  speaking = null
  current?.cancel?.()
  current?.resolve()
  for (const u of dropped) u.resolve()
}

/** Où en est le canal voix, en millisecondes. */
export interface SpeechState {
  /** Voix encore à entendre : 0 = canal libre ; Infinity = durée inconnue
   *  (file d'attente, TTS, manifest pas encore chargé). */
  remaining: number
  /** Temps écoulé depuis que l'énoncé en cours a pris la parole (0 si canal libre). */
  elapsed: number
  /** Temps écoulé depuis qu'une voix est allée au bout de sa phrase
   *  (Infinity si aucune ; une voix interrompue ne compte pas). */
  sinceEnd: number
}

export function speechState(): SpeechState {
  const now = performance.now()
  const sinceEnd = lastSpokenAt === null ? Infinity : now - lastSpokenAt
  if (!speaking) return { remaining: 0, elapsed: 0, sinceEnd }
  const remaining = waiting.length > 0 ? Infinity : (speaking.remaining?.() ?? Infinity)
  return { remaining, elapsed: now - speakingSince, sinceEnd }
}

/** Précharge (fetch + décodage) les clips listés, s'ils existent dans le manifest. */
export function preloadClips(ids: string[]): void {
  void loadManifest().then((manifest) => {
    for (const id of ids) {
      if (manifest.has(id)) getHowl(id)
    }
  })
}
