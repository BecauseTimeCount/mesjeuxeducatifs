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
import { BigButton, FeedbackOverlay, GameShell, LevelEnd, ProgressDots, SpeakerButton } from '@/ui'
import corpus from './corpus.json'
import {
  applyRun,
  FRESH_PROGRESS,
  generateItem,
  isReady,
  ITEMS_PER_RUN,
  judge,
  KEYBOARD,
  lastPlaced,
  lightHouse,
  MAX_REVIEWS,
  MAX_TUNER_LEVEL,
  place,
  removeAt,
  runOrder,
  starsFor,
  startCells,
  streetDone,
  TIER_COUNT,
  TIER_SKILLS,
  wordOf,
} from './logic'
import type { Cells, RdnItem, RdnProgress, TierId } from './logic'
import { House, LIGHT_MS, NightSky, RdnStyles, SignCells, Street, WordModel } from './Street'

// ============================================================
// La Rue des Nombres 🏘️ — écrire en lettres les nombres de un à dix.
// Chaque maison a perdu son nom : l'enfant l'écrit, et ses fenêtres
// s'allument (sept fenêtres pour la maison 7). D'abord les morceaux
// du mot, puis les lettres qu'on n'entend pas, puis le mot entier.
// Le mot se regarde, se cache, puis s'écrit : jamais de recopie.
// ============================================================

const STORE_KEY = 'game:rue-des-nombres'

const META: GameMeta = GAMES_BY_ID.get('rue-des-nombres') ?? {
  id: 'rue-des-nombres',
  title: 'La Rue des Nombres',
  tagline: 'Écris les nombres en lettres et rallume les maisons !',
  icon: '🏘️',
  island: 'nombres',
  accent: '#5e4fa2',
  skills: [...TIER_SKILLS],
  status: 'v2',
}
const ACCENT = META.accent

const TIER_INFO: ReadonlyArray<{ emoji: string; name: string; sub: string }> = [
  { emoji: '🧩', name: 'Les morceaux', sub: 'd · eu · x' },
  { emoji: '👻', name: 'Les lettres perdues', sub: 'se _ t' },
  { emoji: '✏️', name: 'La dictée', sub: 'Tout le mot' },
]

/** Temps minimal où le mot reste visible, même sans voix. */
const LOOK_MS = 2500

// ---------- Corpus local typé ----------

const ENTRIES: ReadonlyMap<string, CorpusEntry> = new Map(
  corpus.entries.map((e): [string, CorpusEntry] => [
    e.id,
    { id: e.id, text: e.text, voice: e.voice === 'eloise' ? 'eloise' : 'denise' },
  ]),
)

function E(id: string): CorpusEntry {
  return ENTRIES.get(id) ?? { id, text: '' }
}

/** Ce que dit une touche : le son d'un morceau du mot, sinon le nom de la lettre. Un fantôme se tait. */
function keyVoice(it: RdnItem, text: string): CorpusEntry | null {
  const own = it.mode === 'pieces' ? wordOf(it.n).pieces.find((p) => p.text === text) : undefined
  if (own) return own.sound === null ? null : { id: own.sound, text }
  return { id: text.length === 1 ? `chl.lettre.${text}` : `mae.touche.${text}`, text }
}

function orderLines(it: RdnItem): CorpusEntry[] {
  const order = { pieces: 'morceaux', gaps: 'manque', write: 'ecris' }[it.mode]
  return [E(`rdn.consigne.${order}`), numberEntry(it.n)]
}

// ---------- Composant principal ----------

type Screen = 'menu' | 'card' | 'play' | 'end'
type Phase = 'look' | 'idle' | 'peek' | 'missed' | 'teaching' | 'success'

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

export default function RueDesNombres() {
  const navigate = useNavigate()

  const [progress, setProgress] = useState<RdnProgress | null>(null)
  const [screen, setScreen] = useState<Screen>('menu')
  const [greeted, setGreeted] = useState(false)
  const [tier, setTier] = useState<TierId>(0)
  /** La maison dont la fiche est ouverte. */
  const [opened, setOpened] = useState(1)
  const [item, setItem] = useState<RdnItem | null>(null)
  const [cells, setCells] = useState<Cells>([])
  /** Le nombre de cases se voit : au départ selon le palier, toujours après une erreur. */
  const [counted, setCounted] = useState(true)
  const [hint, setHint] = useState(false)
  const [phase, setPhase] = useState<Phase>('idle')
  const [overlay, setOverlay] = useState<'success' | null>(null)
  const [resolved, setResolved] = useState(0)
  const [reviewing, setReviewing] = useState(false)
  const [firstTryCorrect, setFirstTryCorrect] = useState(0)
  const [newUnlock, setNewUnlock] = useState(false)
  const [result, setResult] = useState<LevelResult | null>(null)

  const tunerRef = useRef(new Tuner({ min: 0, max: MAX_TUNER_LEVEL }))
  const orderRef = useRef<number[]>([])
  /** Maisons à revenir allumer en fin de partie. */
  const missedRef = useRef<number[]>([])
  const firstTryRef = useRef(true)
  const failsRef = useRef(0)
  /** jeton de séquence audio : tout changement annule la séquence en cours */
  const seqRef = useRef(0)
  /** phrases déjà dites pendant cette visite */
  const heardRef = useRef(new Set<string>())

  // Chargement de la progression + préchargement des clips
  useEffect(() => {
    let alive = true
    void pget<RdnProgress>(STORE_KEY).then((stored) => {
      if (!alive) return
      const prog = reopenTiers(stored ?? FRESH_PROGRESS, TIER_COUNT)
      setProgress(prog)
      setTier(prog.unlockedTier as TierId)
    })
    preloadClips([...corpus.entries.map((e) => e.id), ...KEYBOARD.map((l) => `chl.lettre.${l}`)])
    return () => {
      alive = false
      seqRef.current += 1
    }
  }, [])

  // ---------- Audio ----------

  /** Dit des phrases à la suite ; false si l'enfant a agi entre-temps. */
  const speak = useCallback(async (lines: readonly CorpusEntry[]): Promise<boolean> => {
    const seq = ++seqRef.current
    for (const [i, line] of lines.entries()) {
      await say(line, { interrupt: i === 0 })
      if (seqRef.current !== seq) return false
    }
    return true
  }, [])

  const hush = (): void => {
    seqRef.current += 1
    stopSpeech()
  }

  const replayInstruction = useCallback((): void => {
    if (screen === 'play') {
      if (phase === 'idle' && item) void speak(orderLines(item))
      return
    }
    void speak(screen === 'card' ? cardLines(opened) : [E('rdn.intro')])
  }, [screen, phase, item, opened, speak])

  // ---------- Déroulé d'une partie ----------

  /** Le mot se montre, se dit, puis se cache. */
  const look = async (it: RdnItem, prog: RdnProgress): Promise<void> => {
    setPhase('look')
    const lines = [E('rdn.consigne.regarde'), numberEntry(it.n)]
    // Le secret se raconte tant que la maison n'a jamais été allumée.
    if (!prog.lit[it.n]) lines.push(E(`rdn.secret.${it.n}`))
    const [spoken] = await Promise.all([speak(lines), wait(LOOK_MS)])
    if (spoken) hideModel(it)
  }

  const hideModel = (it: RdnItem): void => {
    sfx('whoosh')
    setPhase('idle')
    const first = !heardRef.current.has('cache')
    heardRef.current.add('cache')
    void speak(first ? [E('rdn.consigne.cache')] : [numberEntry(it.n)])
  }

  const setUp = (it: RdnItem, prog: RdnProgress, opening?: CorpusEntry): void => {
    firstTryRef.current = true
    failsRef.current = 0
    setItem(it)
    setCells(startCells(it))
    setCounted(it.counted)
    setHint(false)
    setPhase('idle')
    if (it.look) void look(it, prog)
    else void speak(opening ? [opening, ...orderLines(it)] : orderLines(it))
  }

  const startRun = (t: TierId): void => {
    if (!progress) return
    tunerRef.current = resumeTuner(`${META.id}:${t}`, { min: 0, max: MAX_TUNER_LEVEL })
    orderRef.current = runOrder(progress)
    missedRef.current = []
    setTier(t)
    setResolved(0)
    setReviewing(false)
    setFirstTryCorrect(0)
    setOverlay(null)
    setResult(null)
    setNewUnlock(false)
    setGreeted(true)
    setScreen('play')
    setUp(generateItem(t, tunerRef.current.level, orderRef.current[0]), progress)
  }

  const succeed = async (it: RdnItem): Promise<void> => {
    const seq = ++seqRef.current
    const clean = firstTryRef.current
    // Une maison revue en fin de partie s'allume, mais ne compte ni étoile ni maîtrise.
    if (!reviewing) {
      void recordAttempt(it.skill, clean)
      tunerRef.current.onResult(clean)
      if (clean) setFirstTryCorrect((c) => c + 1)
      else missedRef.current.push(it.n)
    }
    if (clean && progress) {
      const updated = lightHouse(progress, it.n, it.tier)
      setProgress(updated)
      void pset(STORE_KEY, updated)
    }
    sfx('magic')
    setPhase('success')
    // Le mot qu'on vient d'écrire s'entend en entier pendant que la maison s'allume.
    await Promise.all([say(numberEntry(it.n)), wait(LIGHT_MS)])
    if (seqRef.current === seq) setOverlay('success')
  }

  const finishRun = (t: TierId, base: RdnProgress): void => {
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
    if (!reviewing) {
      const done = resolved + 1
      setResolved(done)
      if (done < ITEMS_PER_RUN) {
        setUp(generateItem(item.tier, tunerRef.current.level, orderRef.current[done]), progress)
        return
      }
      missedRef.current = missedRef.current.slice(0, MAX_REVIEWS)
    }
    const again = missedRef.current.shift()
    if (again === undefined) {
      finishRun(item.tier, progress)
      return
    }
    setReviewing(true)
    // Le mot revient sans se montrer : il vient d'être expliqué.
    const review = { ...generateItem(item.tier, 0, again), look: false }
    setUp(review, progress, reviewing ? undefined : E('rdn.revise'))
  }

  // ---------- L'erreur enseigne ----------

  const teach = async (it: RdnItem, soundsRight: boolean, kept: Cells): Promise<void> => {
    firstTryRef.current = false
    failsRef.current += 1
    const helped = failsRef.current >= 2
    sfx('wrong')
    // Ce qu'il a écrit reste sous ses yeux pendant la première phrase, puis le mot se montre.
    setPhase('missed')
    let heard = false
    try {
      heard = await speak([E(soundsRight ? 'rdn.erreur.oreille' : 'rdn.erreur.regarde')])
      if (heard) {
        setPhase('teaching')
        const told = speak([numberEntry(it.n), E(`rdn.secret.${it.n}`)])
        heard = (await Promise.all([told, wait(LOOK_MS)]))[0]
      }
    } finally {
      // Restauration INCONDITIONNELLE, même si l'explication a été passée.
      setCells(kept)
      setCounted(true)
      if (helped) setHint(true)
      setPhase('idle')
    }
    if (!heard) return
    if (helped) void speak([E('rdn.modele')])
    else void speak([kept.some((c) => c?.key != null) ? E('rdn.complete') : numberEntry(it.n)])
  }

  // ---------- Gestes de l'enfant ----------

  const press = (key: number): void => {
    if (!item || phase !== 'idle') return
    const next = place(item, cells, key, counted)
    if (next === cells) {
      sfx('slide')
      return
    }
    setCells(next)
    const voice = keyVoice(item, item.keys[key])
    sfx(voice ? 'tap' : 'whoosh')
    if (voice) void speak([voice])
    else hush()
  }

  const remove = (index: number): void => {
    if (phase !== 'idle' || index < 0) return
    sfx('slide')
    setCells(removeAt(cells, index, counted))
  }

  const ring = (): void => {
    if (!item || phase !== 'idle' || !isReady(cells)) return
    const verdict = judge(item, cells, counted)
    if (verdict.right) void succeed(item)
    else void teach(item, verdict.soundsRight, verdict.kept)
  }

  /** Revoir le mot : toujours permis, mais le mot n'est plus écrit de mémoire. */
  const peek = async (): Promise<void> => {
    if (!item || phase !== 'idle') return
    sfx('pop')
    firstTryRef.current = false
    setPhase('peek')
    await Promise.all([speak([numberEntry(item.n)]), wait(LOOK_MS)])
    setPhase((p) => (p === 'peek' ? 'idle' : p))
  }

  const openCard = (n: number): void => {
    sfx('tap')
    setGreeted(true)
    setOpened(n)
    setScreen('card')
    void speak(cardLines(n))
  }

  // ---------- Rendus ----------

  const renderMenu = (prog: RdnProgress): ReactNode => (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-4 p-3">
      <div className="flex w-full items-center gap-3">
        <SpeakerButton entry={E(streetDone(prog) ? 'rdn.rue.finie' : 'rdn.intro')} autoPlay={!greeted} />
        <p className="text-lg leading-tight font-extrabold text-ink">
          {streetDone(prog)
            ? 'Toute la rue brille !'
            : 'Écris le nom des maisons pour les rallumer. Touche une maison pour voir son secret.'}
        </p>
      </div>
      <Street lit={prog.lit} onOpen={openCard} />
      <div className="grid w-full grid-cols-3 gap-2">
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
                sfx(locked ? 'slide' : 'tap')
                setGreeted(true)
                if (!locked) setTier(t)
                void speak([E(locked ? 'rdn.verrouille' : `rdn.niveau.${t}`)])
              }}
              className={`tap-target card flex flex-col items-center gap-0.5 px-1 py-2 transition-transform active:scale-95 ${locked ? 'opacity-50' : ''}`}
              style={active ? { outline: `4px solid ${ACCENT}` } : undefined}
            >
              <span aria-hidden="true" className="text-3xl">
                {locked ? '🔒' : info.emoji}
              </span>
              <span className="text-sm leading-tight font-extrabold text-ink sm:text-base">{info.name}</span>
              <span className="text-xs font-semibold text-ink-soft">{info.sub}</span>
              <span className="text-sm" aria-label={`${stars} étoile${stars > 1 ? 's' : ''} sur 3`}>
                {'⭐'.repeat(stars)}
                <span className="opacity-30">{'☆'.repeat(3 - stars)}</span>
              </span>
            </button>
          )
        })}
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

  const renderCard = (n: number): ReactNode => {
    const word = wordOf(n)
    const turnTo = (step: number): void => openCard(((n - 1 + step + ITEMS_PER_RUN) % ITEMS_PER_RUN) + 1)
    return (
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 p-3">
        <NightSky className="flex w-full justify-center p-2">
          <House n={n} on plate={String(n)} className="relative h-48 sm:h-64" />
        </NightSky>
        <div className="card flex w-full flex-col items-center gap-3 p-4">
          <WordModel key={n} word={word} />
          <p className="text-center text-lg font-bold text-ink-soft">{word.secret}</p>
        </div>
        <div className="flex w-full items-center justify-between gap-2">
          <BigButton variant="soft" onClick={() => turnTo(-1)} className="px-5">
            <span role="img" aria-label="Maison d’avant">◀️</span>
          </BigButton>
          <BigButton
            variant="accent"
            accent={ACCENT}
            onClick={() => {
              hush()
              setScreen('menu')
            }}
          >
            La rue
          </BigButton>
          <BigButton variant="soft" onClick={() => turnTo(1)} className="px-5">
            <span role="img" aria-label="Maison d’après">▶️</span>
          </BigButton>
        </div>
      </div>
    )
  }

  const renderPlay = (it: RdnItem): ReactNode => {
    const idle = phase === 'idle'
    const solved = phase === 'success'
    const explaining = phase === 'missed' || phase === 'teaching'
    const showModel = phase === 'look' || phase === 'peek' || phase === 'teaching'
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-2 px-3 pb-3 sm:gap-3 landscape:flex-row landscape:items-stretch">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <NightSky className="flex min-h-28 flex-1 basis-28 items-center justify-center">
            <House
              key={`${it.n}-${resolved}-${reviewing}`}
              n={it.n}
              on={solved}
              lighting
              plate={it.heardOnly && !solved ? '?' : String(it.n)}
              className="animate-bounce-in absolute inset-0 h-full w-full p-1"
            />
            {reviewing && (
              <span
                className="absolute top-2 left-2 rounded-full px-3 py-1 text-sm font-extrabold text-white"
                style={{ background: ACCENT }}
              >
                🔁 On la rallume !
              </span>
            )}
          </NightSky>
          <div className="card flex min-h-24 items-center justify-center p-2" aria-live="polite">
            {showModel ? (
              <WordModel word={wordOf(it.n)} />
            ) : (
              <div className={`w-full ${phase === 'missed' ? 'animate-shake-soft' : ''}`}>
                <SignCells
                  cells={cells}
                  hint={hint ? it.answer : undefined}
                  counted={counted}
                  done={solved}
                  onRemove={remove}
                />
              </div>
            )}
          </div>
        </div>

        <div className="flex w-full shrink-0 flex-col justify-center gap-2 landscape:w-[360px]">
          {phase === 'look' ? (
            <BigButton
              variant="accent"
              accent={ACCENT}
              className="self-center text-2xl"
              onClick={() => hideModel(it)}
            >
              <span aria-hidden="true">🙈</span> Cache-le !
            </BigButton>
          ) : (
            <div
              aria-disabled={!idle}
              className={`flex flex-col gap-2 ${idle ? '' : 'pointer-events-none'} ${
                explaining || phase === 'peek' ? 'opacity-40' : ''
              }`}
            >
              <div
                className={
                  it.mode === 'write'
                    ? 'grid grid-cols-5 gap-1.5'
                    : 'flex flex-wrap justify-center gap-2.5 px-4'
                }
              >
                {it.keys.map((text, i) => {
                  const used = it.mode === 'pieces' && cells.some((c) => c?.key === i)
                  return (
                    <button
                      key={`${i}-${text}`}
                      type="button"
                      onClick={() => press(i)}
                      disabled={used}
                      aria-label={`Touche ${text}`}
                      className={`tap-target flex h-16 items-center justify-center rounded-2xl border-b-4 border-ink/20 bg-white text-3xl font-extrabold text-ink shadow-card transition-transform duration-75 active:translate-y-0.5 active:scale-90 ${
                        it.mode === 'write' ? '' : 'min-w-20 px-3 text-4xl'
                      } ${used ? 'opacity-20' : ''}`}
                    >
                      {text}
                    </button>
                  )
                })}
              </div>
              <div className="flex items-center justify-center gap-2">
                <BigButton variant="soft" className="px-4 text-2xl" onClick={() => void peek()}>
                  <span role="img" aria-label="Revoir le mot">👀</span>
                </BigButton>
                <BigButton
                  variant="soft"
                  className="px-4 text-2xl"
                  disabled={lastPlaced(cells) === -1}
                  onClick={() => remove(lastPlaced(cells))}
                >
                  <span role="img" aria-label="Effacer">⌫</span>
                </BigButton>
                <BigButton
                  variant="accent"
                  accent={ACCENT}
                  className="flex-1 px-4 whitespace-nowrap"
                  disabled={!isReady(cells)}
                  onClick={ring}
                >
                  <span aria-hidden="true">🔔</span> Je sonne !
                </BigButton>
              </div>
            </div>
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
      onSkip={phase === 'missed' || phase === 'teaching' ? hush : undefined}
    >
      <RdnStyles />
      {!progress && (
        <div className="flex flex-1 items-center justify-center">
          <div className="animate-floaty text-5xl" role="status" aria-label="Chargement">
            🏘️
          </div>
        </div>
      )}
      {progress && screen === 'menu' && renderMenu(progress)}
      {progress && screen === 'card' && renderCard(opened)}
      {screen === 'play' && item && renderPlay(item)}
      {progress && screen === 'end' && result && (
        <div className="flex flex-1 flex-col">
          {newUnlock && (
            <div
              className="animate-bounce-in card mx-auto mt-3 flex items-center gap-2 px-5 py-2 text-lg font-extrabold"
              style={{ color: ACCENT }}
            >
              🔓 Nouveau niveau débloqué !
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              sfx('tap')
              // Le niveau qui vient de s'ouvrir est déjà choisi dans la rue.
              if (newUnlock) setTier(progress.unlockedTier as TierId)
              setScreen('menu')
            }}
            className="tap-target animate-bounce-in card mx-auto mt-3 flex items-center gap-2 px-5 text-lg font-extrabold text-ink transition-transform active:scale-95"
          >
            <span aria-hidden="true">🏘️</span> Voir ma rue
          </button>
          <LevelEnd result={result} onReplay={() => startRun(tier)} onHome={() => navigate('/')} />
        </div>
      )}
      <FeedbackOverlay kind={overlay} onDone={advance} />
    </GameShell>
  )
}

/** Ce que raconte la fiche d'une maison. */
function cardLines(n: number): CorpusEntry[] {
  return [numberEntry(n), E(`rdn.secret.${n}`)]
}
