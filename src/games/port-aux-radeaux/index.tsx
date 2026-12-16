import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { numberEntry } from '@/content/numbers'
import { resumeTuner, Tuner } from '@/engine/adaptive'
import { preloadClips, say, sfx, stopSpeech } from '@/engine/audio'
import { recordAttempt } from '@/engine/mastery'
import { pget, pset } from '@/engine/storage'
import { reopenTiers } from '@/engine/tiers'
import type { CorpusEntry, GameMeta, LevelResult } from '@/engine/types'
import { GAMES_BY_ID } from '@/games.manifest'
import {
  BigButton,
  FeedbackOverlay,
  GameShell,
  LevelEnd,
  Mascot,
  NumPad,
  ProgressDots,
  SpeakerButton,
} from '@/ui'
import corpus from './corpus.json'
import { FlagBoard } from './FlagBoard'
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
  runningTotals,
  starsFor,
  TIER_COUNT,
  TIER_SKILLS,
  turn,
} from './logic'
import type { Asked, BuildVerdict, ParItem, ParProgress, Raft, TierId } from './logic'
import { BOARD_MS, ParStyles, PlankButton, RaftScene, ToolButton } from './RaftScene'
import type { SceneView } from './RaftScene'

// ============================================================
// Le Port aux Radeaux ⛵ — la multiplication, du sens de « fois »
// (CP) aux tables dans les deux sens (CE1). Un radeau de 3 planches
// de 4 places, c'est 3 fois 4 : l'enfant le construit, puis appelle
// le bon nombre de passagers, puis trouve combien de planches il faut.
// L'erreur se voit : places vides, ou passagers restés à quai.
// ============================================================

const STORE_KEY = 'game:port-aux-radeaux'

const META: GameMeta = GAMES_BY_ID.get('port-aux-radeaux') ?? {
  id: 'port-aux-radeaux',
  title: 'Le Port aux Radeaux',
  tagline: 'Multiplie les places pour que tout le monde embarque !',
  icon: '⛵',
  island: 'nombres',
  accent: '#e85d4a',
  skills: [...TIER_SKILLS],
  status: 'v2',
}
const ACCENT = META.accent

const TIER_INFO: ReadonlyArray<{ emoji: string; name: string; sub: string }> = [
  { emoji: '🪵', name: 'Le chantier', sub: 'Construire « 3 fois 4 »' },
  { emoji: '🐰', name: 'Le lagon', sub: 'Tables de 2, 5 et 10' },
  { emoji: '🦊', name: 'La grande baie', sub: 'Tables de 3 et 4' },
  { emoji: '🐳', name: 'La haute mer', sub: 'Tables de 6, 7, 8 et 9' },
  { emoji: '🔎', name: 'Le ponton bondé', sub: 'Combien de planches ?' },
]

/** Une espèce par radeau de la partie. */
const ANIMALS = ['🐰', '🦊', '🐻', '🐱', '🐶', '🐸', '🐼', '🐷'] as const

const TURN_MS = 620

const BUILD_ERRORS: Readonly<Record<Exclude<BuildVerdict, 'right' | 'turned'>, string>> = {
  uneven: 'par.erreur.pareilles',
  planks: 'par.erreur.planches',
  seats: 'par.erreur.places',
}

// ---------- Corpus local typé ----------

function toVoice(v: string | undefined): CorpusEntry['voice'] {
  return v === 'denise' || v === 'eloise' || v === 'henri' ? v : undefined
}

const ENTRIES: ReadonlyMap<string, CorpusEntry> = new Map(
  corpus.entries.map((e): [string, CorpusEntry] => [
    e.id,
    { id: e.id, text: e.text, voice: toVoice(e.voice) },
  ]),
)

function E(id: string): CorpusEntry {
  return ENTRIES.get(id) ?? { id, text: '' }
}

// ---------- Dire et écrire un calcul ----------

/** « Trois fois… quatre places. » */
function calcLines({ rows, seats }: Raft): CorpusEntry[] {
  return [E(`par.fois.${rows}`), E(`par.places.${seats}`)]
}

function orderLines(it: ParItem): CorpusEntry[] {
  if (it.mode === 'build') return [E('par.consigne.construis'), ...calcLines(it)]
  if (it.mode === 'call') return [...calcLines(it), E('par.consigne.appelle')]
  return [
    E('par.consigne.ponton'),
    numberEntry(it.total),
    E('par.consigne.chaque'),
    E(`par.places.${it.seats}`),
    E('par.consigne.combien'),
  ]
}

function orderText({ mode, rows, seats, total }: ParItem): string {
  if (mode === 'build') return `Construis un radeau de ${rows} fois ${seats} places !`
  if (mode === 'call') return `${rows} fois ${seats} place${seats > 1 ? 's' : ''} : combien de passagers ?`
  return `${total} passagers, des planches de ${seats} places : combien de planches ?`
}

function planksOf({ rows, seats }: Raft): number[] {
  return Array<number>(rows).fill(seats)
}

/** La voile : « 3 fois 4 » et des additions au CP, le signe × ensuite. */
function sailText(it: ParItem, state: 'asked' | 'cut' | 'solved'): string {
  const { mode, rows, seats, total } = it
  if (mode === 'build') {
    return state === 'solved' ? `${planksOf(it).join(' + ')} = ${total}` : `${rows} fois ${seats}`
  }
  if (state === 'solved') return `${rows} × ${seats} = ${total}`
  if (mode === 'planks') return `? × ${seats} = ${total}`
  const parts = state === 'cut' ? cut(it) : null
  return parts ? parts.map((n) => `${n} × ${seats}`).join(' + ') : `${rows} × ${seats}`
}

function sum(planks: readonly number[]): number {
  return planks.reduce((n, seats) => n + seats, 0)
}

// ---------- Composant principal ----------

type Screen = 'menu' | 'play' | 'end' | 'flags'
type Phase = 'idle' | 'turning' | 'teaching' | 'success'
/** Dit une phrase ; false si l'enfant a passé l'explication entre-temps. */
type Tell = (entry: CorpusEntry) => Promise<boolean>

export default function PortAuxRadeaux() {
  const navigate = useNavigate()

  const [progress, setProgress] = useState<ParProgress | null>(null)
  const [screen, setScreen] = useState<Screen>('menu')
  const [greeted, setGreeted] = useState(false)
  const [tier, setTier] = useState<TierId>(0)
  const [item, setItem] = useState<ParItem | null>(null)
  /** Change à chaque radeau de la partie : le nouveau arrive du large. */
  const [ship, setShip] = useState(0)
  /** Tables : le nombre de passagers tapé. */
  const [value, setValue] = useState('')
  /** Chantier et ponton bondé : les planches posées. */
  const [planks, setPlanks] = useState<number[]>([])
  const [isCut, setIsCut] = useState(false)
  /** La bâche est enlevée après une erreur : le nouvel essai se fait à découvert. */
  const [uncovered, setUncovered] = useState(false)
  const [hint, setHint] = useState(false)
  /** Ce que montre le lagon pendant une explication ou un départ. */
  const [demo, setDemo] = useState<SceneView | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [overlay, setOverlay] = useState<'success' | null>(null)
  const [resolved, setResolved] = useState(0)
  const [firstTryCorrect, setFirstTryCorrect] = useState(0)
  /** Fanions hissés pendant la partie. */
  const [newFlags, setNewFlags] = useState<string[]>([])
  const [newUnlock, setNewUnlock] = useState(false)
  const [result, setResult] = useState<LevelResult | null>(null)

  const tunerRef = useRef(new Tuner({ min: 0, max: MAX_TUNER_LEVEL }))
  const historyRef = useRef<Asked[]>([])
  const firstTryRef = useRef(true)
  const failsRef = useRef(0)
  /** jeton de séquence audio : tout changement annule la séquence en cours */
  const seqRef = useRef(0)
  /** jeton de la consigne en train d'être dite, 0 sinon */
  const orderRef = useRef(0)
  /** outils déjà expliqués pendant cette visite */
  const knownTools = useRef(new Set<string>())
  const timer = useRef<number | undefined>(undefined)

  // Chargement de la progression + préchargement des clips
  useEffect(() => {
    let alive = true
    void pget<ParProgress>(STORE_KEY).then((stored) => {
      if (!alive) return
      const prog = reopenTiers(stored ?? FRESH_PROGRESS, TIER_COUNT)
      setProgress(prog)
      setTier(prog.unlockedTier as TierId)
    })
    preloadClips(corpus.entries.map((e) => e.id))
    return () => {
      alive = false
      seqRef.current += 1
      window.clearTimeout(timer.current)
    }
  }, [])

  // ---------- Audio ----------

  /** Dit des phrases à la suite ; la première coupe ce qui se disait. */
  const speak = useCallback(async (lines: readonly CorpusEntry[]): Promise<void> => {
    const seq = ++seqRef.current
    for (const [i, line] of lines.entries()) {
      await say(line, { interrupt: i === 0 })
      if (seqRef.current !== seq) return
    }
  }, [])

  const speakOrder = useCallback(
    async (it: ParItem): Promise<void> => {
      const spoken = speak(orderLines(it))
      orderRef.current = seqRef.current
      await spoken
      if (orderRef.current === seqRef.current) orderRef.current = 0
    },
    [speak],
  )

  /** L'explication d'un outil, la première fois de la visite seulement. */
  const firstUse = (id: string): CorpusEntry[] => {
    if (knownTools.current.has(id)) return []
    knownTools.current.add(id)
    return [E(id)]
  }

  const replayInstruction = useCallback((): void => {
    if (screen === 'play') {
      // Pendant une explication ou un départ, la relecture est ignorée.
      if (phase === 'idle' && item) void speakOrder(item)
      return
    }
    void say(E(screen === 'flags' ? 'par.fanions' : 'par.intro'))
  }, [screen, phase, item, speakOrder])

  // ---------- Déroulé d'une partie ----------

  const setUp = (it: ParItem): void => {
    firstTryRef.current = true
    failsRef.current = 0
    setItem(it)
    setShip((n) => n + 1)
    setValue('')
    setPlanks([])
    setIsCut(false)
    setUncovered(false)
    setHint(false)
    setDemo(null)
    setPhase('idle')
    // Les nombres qu'une explication compterait, planche par planche.
    preloadClips(runningTotals(it).map((n) => numberEntry(n).id))
    void speakOrder(it)
  }

  const startRun = (t: TierId): void => {
    if (!progress) return
    tunerRef.current = resumeTuner(`${META.id}:${t}`, { min: 0, max: MAX_TUNER_LEVEL })
    historyRef.current = []
    setTier(t)
    setResolved(0)
    setFirstTryCorrect(0)
    setNewFlags([])
    setOverlay(null)
    setResult(null)
    setNewUnlock(false)
    setGreeted(true)
    setScreen('play')
    setUp(generateItem(t, tunerRef.current.level, progress.flags, []))
  }

  /** Le fanion est gardé tout de suite, même si la partie s'arrête là. */
  const hoistFlag = (it: ParItem): void => {
    if (!progress || progress.flags.includes(flagKey(it))) return
    const updated = { ...progress, flags: hoist(progress.flags, it) }
    setProgress(updated)
    setNewFlags((keys) => [...keys, flagKey(it)])
    void pset(STORE_KEY, updated)
  }

  /** Tout le monde embarque, puis le radeau part derrière l'overlay. */
  const succeed = (it: ParItem): void => {
    seqRef.current += 1
    stopSpeech()
    // Résolution de l'item : maîtrise + Tuner, UNE seule fois.
    const wasFirst = firstTryRef.current
    const pennant = wasFirst && it.mode !== 'build'
    void recordAttempt(it.skill, wasFirst)
    tunerRef.current.onResult(wasFirst)
    historyRef.current.push({ rows: it.rows, seats: it.seats, ok: wasFirst })
    if (wasFirst) setFirstTryCorrect((c) => c + 1)
    if (pennant) hoistFlag(it)
    sfx(pennant ? 'coin' : 'pop')
    const aboard: SceneView = {
      planks: planksOf(it),
      assembled: true,
      sail: sailText(it, 'solved'),
      seated: it.total,
      labelled: true,
      pennant,
    }
    setPhase('success')
    setDemo(aboard)
    timer.current = window.setTimeout(() => {
      setDemo({ ...aboard, motion: 'leave' })
      void say(E('par.bravo'), { brief: true })
      setOverlay('success')
    }, BOARD_MS)
  }

  const finishRun = (t: TierId, base: ParProgress): void => {
    const stars = starsFor(firstTryCorrect, ITEMS_PER_RUN)
    const updated = applyRun(base, t, stars)
    const unlockedNow = updated.unlockedTier > base.unlockedTier
    if (unlockedNow) sfx('levelup')
    setNewUnlock(unlockedNow)
    setResult({ gameId: META.id, stars, firstTryCorrect, total: ITEMS_PER_RUN })
    setProgress(updated)
    void pset(STORE_KEY, updated)
    setScreen('end')
  }

  const advance = (): void => {
    setOverlay(null)
    if (!item || !progress) return
    const done = resolved + 1
    setResolved(done)
    if (done >= ITEMS_PER_RUN) finishRun(item.tier, progress)
    else setUp(generateItem(item.tier, tunerRef.current.level, progress.flags, historyRef.current))
  }

  // ---------- L'erreur enseigne ----------

  /** Montre et dit POURQUOI, puis rend TOUJOURS la main dans le même contexte. */
  const teach = async (it: ParItem, steps: (tell: Tell) => Promise<void>): Promise<void> => {
    const seq = ++seqRef.current
    firstTryRef.current = false
    failsRef.current += 1
    const helped = failsRef.current >= 2
    stopSpeech()
    sfx('wrong')
    setPhase('teaching')
    const tell: Tell = async (entry) => {
      await say(entry, { interrupt: false })
      return seqRef.current === seq
    }
    try {
      await steps(tell)
    } finally {
      // Restauration INCONDITIONNELLE : le jeton seqRef n'annule que la suite
      // audio, jamais le retour en phase 'idle' (sinon soft-lock).
      setDemo(null)
      setValue('')
      setPlanks([])
      setIsCut(false)
      setUncovered(true)
      setPhase('idle')
      // Indice automatique après 2 échecs : il s'affiche même si l'explication a été passée.
      if (helped) setHint(true)
    }
    if (seqRef.current !== seq) return
    if (!helped) await tell(E('par.a-toi'))
    else if (it.mode !== 'call') await tell(E('par.modele'))
    else if (await tell(E('par.indice'))) await tell(numberEntry(it.total))
  }

  /** Les planches s'éclairent une à une : « quatre, huit, douze ». */
  const countPlanks = async (
    it: ParItem,
    tell: Tell,
    show: (done: number, total: number) => SceneView,
  ): Promise<boolean> => {
    for (const [i, total] of runningTotals(it).entries()) {
      setDemo({ ...show(i + 1, total), lit: i, counted: i + 1 })
      sfx('tap')
      if (!(await tell(numberEntry(total)))) return false
    }
    return true
  }

  /** Le chantier : on regarde le modèle, puis on compte ses places. */
  const teachBuild = (it: ParItem, verdict: keyof typeof BUILD_ERRORS): Promise<void> =>
    teach(it, async (tell) => {
      const sail = sailText(it, 'asked')
      setDemo({ planks, sail })
      if (!(await tell(E(BUILD_ERRORS[verdict])))) return
      const model: SceneView = { planks: planksOf(it), sail, labelled: true }
      setDemo(model)
      for (const line of [E('par.regarde'), ...calcLines(it)]) if (!(await tell(line))) return
      await countPlanks(it, tell, () => model)
    })

  /** Les tables : ils embarquent, l'erreur se voit, puis on compte les places. */
  const teachCall = (it: ParItem, called: number): Promise<void> =>
    teach(it, async (tell) => {
      const raft: SceneView = {
        planks: planksOf(it),
        assembled: true,
        sail: sailText(it, 'asked'),
        labelled: true,
      }
      const tooFew = called < it.total
      setDemo({
        ...raft,
        seated: Math.min(called, it.total),
        blink: tooFew,
        waiting: Math.max(0, called - it.total),
        stranded: !tooFew,
      })
      if (!(await tell(E(tooFew ? 'par.erreur.vides' : 'par.erreur.trop')))) return
      if (!(await tell(E('par.comptons')))) return
      await countPlanks(it, tell, () => raft)
    })

  /** Le ponton bondé : ils embarquent, puis on pose les planches jusqu'au dernier passager. */
  const teachPlanks = (it: ParItem): Promise<void> =>
    teach(it, async (tell) => {
      const sail = sailText(it, 'asked')
      const places = sum(planks)
      const tooMany = places > it.total
      setDemo({
        planks,
        sail,
        labelled: true,
        seated: Math.min(places, it.total),
        blink: tooMany,
        waiting: Math.max(0, it.total - places),
        stranded: !tooMany,
      })
      if (!(await tell(E(tooMany ? 'par.erreur.vides' : 'par.erreur.quai')))) return
      const all = planksOf(it)
      const counted = await countPlanks(it, tell, (done, total) => ({
        planks: all.slice(0, done),
        sail,
        labelled: true,
        seated: total,
        waiting: it.total - total,
      }))
      if (counted && (await tell(E('par.il-en-faut')))) await tell(numberEntry(it.rows))
    })

  /** Bouton ⏭️ : écourte l'explication, la main revient tout de suite à l'enfant. */
  const skipTeaching = (): void => {
    seqRef.current += 1
    stopSpeech()
  }

  // ---------- Gestes de l'enfant ----------

  const addPlank = (seats: number): void => {
    if (!item || phase !== 'idle') return
    if (planks.length >= MAX_FACTOR) {
      sfx('slide')
      return
    }
    sfx('pop')
    const next = [...planks, seats]
    setPlanks(next)
    // Au chantier, on entend le radeau grandir : « quatre… huit… douze ». Pas au
    // ponton bondé (ce serait la réponse), ni par-dessus la consigne.
    const ordering = orderRef.current !== 0 && orderRef.current === seqRef.current
    if (item.mode === 'build' && !ordering) void speak([numberEntry(sum(next))])
  }

  const removePlank = (): void => {
    if (phase !== 'idle' || planks.length === 0) return
    sfx('slide')
    setPlanks(planks.slice(0, -1))
  }

  const launch = (): void => {
    if (!item || phase !== 'idle' || planks.length === 0) return
    if (item.mode === 'planks') {
      if (judgeBoarding(item.total, sum(planks)) === 'right') succeed(item)
      else void teachPlanks(item)
      return
    }
    const verdict = judgeRaft(item, planks)
    if (verdict === 'right') succeed(item)
    else if (verdict === 'turned') void turnThenLaunch(item)
    else void teachBuild(item, verdict)
  }

  /** « 3 fois 4 » construit avec 4 planches de 3 : juste, le radeau tourne pour le montrer. */
  const turnThenLaunch = async (it: ParItem): Promise<void> => {
    setPhase('turning')
    sfx('slide')
    const turned = new Promise<void>((resolve) => {
      timer.current = window.setTimeout(resolve, TURN_MS)
    })
    await Promise.all([turned, speak(firstUse('par.outil.retourne'))])
    succeed(it)
  }

  const turnRaft = (): void => {
    if (!item || phase !== 'idle') return
    sfx('slide')
    const turned = turn(item)
    setIsCut(false)
    setPhase('turning')
    void speak([...firstUse('par.outil.tourne'), ...calcLines(turned)])
    timer.current = window.setTimeout(() => {
      setItem(turned)
      setPhase('idle')
    }, TURN_MS)
  }

  const cutRaft = (): void => {
    const parts = item && cut(item)
    if (!parts || phase !== 'idle') return
    sfx('slide')
    setIsCut(!isCut)
    if (isCut) return
    const [first, rest] = parts.map((rows) => calcLines({ rows, seats: item.seats }))
    void speak([...firstUse('par.outil.coupe'), ...first, E('par.outil.plus'), ...rest])
  }

  const callPassengers = (): void => {
    if (!item || phase !== 'idle' || value.length === 0) return
    const called = Number(value)
    if (judgeBoarding(called, item.total) === 'right') succeed(item)
    else void teachCall(item, called)
  }

  // ---------- Rendus ----------

  const renderMenu = (prog: ParProgress): ReactNode => (
    <div className="mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center gap-5 p-4">
      <div className="flex items-center gap-4">
        <Mascot mood="happy" size={72} />
        <SpeakerButton entry={E('par.intro')} autoPlay={!greeted} />
      </div>
      <p className="text-center text-lg font-extrabold text-ink">
        Aide les animaux à traverser le lagon !
      </p>
      <div className="grid w-full grid-cols-2 gap-3">
        {TIER_INFO.map((info, i) => {
          const t = i as TierId
          const locked = t > prog.unlockedTier
          const stars = prog.bestStars[t] ?? 0
          const active = tier === t && !locked
          return (
            <button
              key={info.name}
              type="button"
              aria-pressed={active}
              aria-label={locked ? `${info.name} (verrouillé)` : info.name}
              onClick={() => {
                if (locked) {
                  sfx('slide')
                  return
                }
                sfx('tap')
                setTier(t)
                void say(E(`par.niveau.${t}`))
              }}
              className={`tap-target card flex flex-col items-center gap-0.5 p-3 transition-transform active:scale-95 ${locked ? 'opacity-50' : ''}`}
              style={active ? { outline: `4px solid ${ACCENT}` } : undefined}
            >
              <span aria-hidden="true" className="text-3xl">
                {locked ? '🔒' : info.emoji}
              </span>
              <span className="text-base leading-tight font-extrabold text-ink">{info.name}</span>
              <span className="text-xs font-semibold text-ink-soft">{info.sub}</span>
              <span className="text-sm" aria-label={`${stars} étoile${stars > 1 ? 's' : ''} sur 3`}>
                {'⭐'.repeat(stars)}
                <span className="opacity-30">{'☆'.repeat(3 - stars)}</span>
              </span>
            </button>
          )
        })}
        <button
          type="button"
          onClick={() => {
            sfx('tap')
            openFlags()
          }}
          className="tap-target card flex flex-col items-center justify-center gap-0.5 p-3 transition-transform active:scale-95"
        >
          <span aria-hidden="true" className="text-3xl">🚩</span>
          <span className="text-base leading-tight font-extrabold text-ink">Mes fanions</span>
          <span className="text-xs font-semibold text-ink-soft">
            {countFlags(prog.flags)} sur {FLAG_CELLS}
          </span>
        </button>
      </div>
      <BigButton
        variant="accent"
        accent={ACCENT}
        className="w-full max-w-xs text-2xl"
        onClick={() => startRun(tier)}
      >
        Jouer !
      </BigButton>
    </div>
  )

  const openFlags = (): void => {
    setGreeted(true)
    setScreen('flags')
  }

  const renderFlags = (prog: ParProgress): ReactNode => {
    const count = countFlags(prog.flags)
    return (
      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center gap-4 p-3">
        <div className="flex items-center gap-3">
          <SpeakerButton
            entry={E(count === FLAG_CELLS ? 'par.fanions.tous' : 'par.fanions')}
            autoPlay
          />
          <p className="text-xl font-extrabold text-ink">
            {count} fanion{count > 1 ? 's' : ''} sur {FLAG_CELLS}
          </p>
        </div>
        <FlagBoard flags={prog.flags} fresh={newFlags} />
        <BigButton variant="accent" accent={ACCENT} onClick={() => setScreen('menu')}>
          Retour au port
        </BigButton>
      </div>
    )
  }

  const renderPlay = (it: ParItem): ReactNode => {
    const calling = it.mode === 'call'
    const sizes = it.mode === 'build' ? plankSizes(it) : [it.seats]
    const view: SceneView = demo ?? {
      planks: calling ? planksOf(it) : planks,
      assembled: calling,
      sail: sailText(it, isCut ? 'cut' : 'asked'),
      cover: uncovered ? 'none' : it.cover,
      labelled: it.mode !== 'build' || hint,
      cut: isCut,
      counted: calling && hint ? it.rows : 0,
      ghost: !calling && hint ? planksOf(it) : undefined,
      waiting: it.mode === 'planks' ? it.total : 0,
      motion: phase === 'turning' ? 'turn' : undefined,
    }
    // Un radeau qui grandit ne change de taille qu'une fois, au-delà de cinq planches
    // (ou des six de la commande, au chantier).
    const laid = Math.max(view.planks.length, view.ghost?.length ?? 0)
    const usual = it.mode === 'build' ? Math.max(5, it.rows) : 5
    const room = calling
      ? it
      : { rows: laid > usual ? MAX_FACTOR : usual, seats: Math.max(...sizes) }
    const idle = phase === 'idle'

    return (
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-2 px-3 pb-3 sm:gap-3 landscape:flex-row landscape:items-stretch">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p className="text-center text-lg leading-tight font-extrabold text-ink" aria-live="polite">
            {orderText(it)}
          </p>
          <RaftScene
            view={view}
            emoji={ANIMALS[resolved % ANIMALS.length]}
            room={room}
            shipKey={ship}
            tools={
              idle && !(calling && hint) ? (
                calling ? (
                  <>
                    <ToolButton emoji="🔄" label="Tourne" name="Tourner le radeau" onUse={turnRaft} />
                    <ToolButton
                      emoji="✂️"
                      label={isCut ? 'Recolle' : 'Coupe'}
                      name={isCut ? 'Recoller le radeau' : 'Couper le radeau après cinq planches'}
                      onUse={cutRaft}
                      disabled={cut(it) === null}
                    />
                  </>
                ) : (
                  <ToolButton
                    emoji="↩️"
                    label="Enlève"
                    name="Enlever la dernière planche"
                    onUse={removePlank}
                    disabled={planks.length === 0}
                  />
                )
              ) : undefined
            }
          />
        </div>

        <div
          aria-disabled={!idle}
          className={`flex w-full shrink-0 flex-col justify-center gap-2 landscape:w-[344px] ${
            idle ? '' : 'pointer-events-none'
          } ${phase === 'teaching' ? 'opacity-40' : ''}`}
        >
          {calling ? (
            <div className={`rounded-card ${hint && idle ? 'animate-pulse-glow' : ''}`}>
              <NumPad compact value={value} onChange={setValue} onValidate={callPassengers} />
            </div>
          ) : (
            <>
              <div className={`grid gap-2 ${sizes.length > 1 ? 'grid-cols-2' : ''}`}>
                {sizes.map((seats) => (
                  <PlankButton key={seats} seats={seats} onAdd={() => addPlank(seats)} />
                ))}
              </div>
              <BigButton onClick={launch} disabled={planks.length === 0} className="w-full">
                <span aria-hidden="true">{it.mode === 'build' ? '⚓' : '📣'}</span>
                {it.mode === 'build' ? 'Larguez les amarres !' : 'Embarquez !'}
              </BigButton>
            </>
          )}
        </div>
      </div>
    )
  }

  return (
    <GameShell
      meta={META}
      hud={screen === 'play' ? <ProgressDots total={ITEMS_PER_RUN} done={resolved} /> : undefined}
      onReplayInstruction={replayInstruction}
      onSkip={phase === 'teaching' ? skipTeaching : undefined}
    >
      <ParStyles />
      {!progress && (
        <div className="flex flex-1 items-center justify-center">
          <div className="animate-floaty text-5xl" role="status" aria-label="Chargement">
            ⛵
          </div>
        </div>
      )}
      {progress && screen === 'menu' && renderMenu(progress)}
      {progress && screen === 'flags' && renderFlags(progress)}
      {screen === 'play' && item && renderPlay(item)}
      {screen === 'end' && result && (
        <div className="flex flex-1 flex-col">
          {newUnlock && (
            <div
              className="animate-bounce-in card mx-auto mt-3 flex items-center gap-2 px-5 py-2 text-lg font-extrabold"
              style={{ color: ACCENT }}
            >
              🔓 Nouvelle traversée débloquée !
            </div>
          )}
          {newFlags.length > 0 && (
            <button
              type="button"
              onClick={() => {
                sfx('tap')
                openFlags()
              }}
              className="tap-target animate-bounce-in card mx-auto mt-3 flex items-center gap-2 px-5 text-lg font-extrabold text-ink transition-transform active:scale-95"
            >
              <span aria-hidden="true">🚩</span>
              {newFlags.length > 1 ? 'Voir mes nouveaux fanions' : 'Voir mon nouveau fanion'}
            </button>
          )}
          <LevelEnd result={result} onReplay={() => startRun(tier)} onHome={() => navigate('/')} />
        </div>
      )}
      <FeedbackOverlay kind={overlay} onDone={advance} />
    </GameShell>
  )
}
