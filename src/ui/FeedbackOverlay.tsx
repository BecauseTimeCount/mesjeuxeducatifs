import { useEffect, useMemo, useRef } from 'react'
import type { CSSProperties } from 'react'
import { BRIEF_MS, say, sfx, speechState } from '@/engine/audio'
import { pick } from '@/engine/rng'
import { uiEntry } from '@/ui/corpus'

export interface FeedbackOverlayProps {
  kind: 'success' | 'retry' | null
  message?: string
  onDone: () => void
}

/** Le mot affiché et le clip qui le dit : l'enfant entend ce qu'il voit. */
const SUCCESS_WORDS = [
  { label: 'Bravo !', clip: 'ui.bravo' },
  { label: 'Super !', clip: 'ui.super' },
  { label: 'Génial !', clip: 'ui.genial' },
  { label: 'Bien joué !', clip: 'ui.bien-joue' },
  { label: 'Quel talent !', clip: 'ui.quel-talent' },
  { label: 'Magnifique !', clip: 'ui.magnifique' },
] as const

const SPARKLES: ReadonlyArray<{ style: CSSProperties; delay: number }> = [
  { style: { top: -12, left: -10 }, delay: 0 },
  { style: { top: -16, right: -8 }, delay: 0.1 },
  { style: { bottom: -12, left: '50%' }, delay: 0.2 },
]

/** Durées minimales d'affichage. */
const SUCCESS_MS = 700
const RETRY_MS = 1100
/** Plafonds : une voix qui finit avant est écoutée jusqu'au bout, pas au-delà.
 *  Une phrase de réussite brève (`say(…, { brief: true })`) y tient toujours. */
const SUCCESS_MAX_MS = BRIEF_MS
const RETRY_MAX_MS = 1500
/** Pas de la réécoute, quand la voix du jeu a pris un peu de retard. */
const LISTEN_STEP_MS = 30
/** La phrase du jeu vient d'être lancée ; une voix plus ancienne est une consigne qui traîne. */
const GAME_LINE_MS = 900
/** Une phrase du jeu finie depuis moins longtemps : on n'en rajoute pas. */
const JUST_SPOKEN_MS = 400
/** Un appui plus tôt est le rebond du geste qui vient de répondre. */
const SKIP_GUARD_MS = 350

/**
 * Overlay de feedback centré. success : 🎉 + mot positif + sfx ;
 * retry : 💪 « Presque ! ». Jamais le mot « faux ».
 * Une seule voix : si le jeu dit déjà sa propre phrase et qu'elle tient dans
 * le temps de l'overlay (une phrase brève y tient toujours), on la laisse
 * finir ; sinon le mot affiché la remplace.
 * Jamais une attente imposée : un appui sur l'écran passe à la suite.
 */
export function FeedbackOverlay({ kind, message, onDone }: FeedbackOverlayProps) {
  const onDoneRef = useRef(onDone)
  const skipRef = useRef<() => void>(() => undefined)

  useEffect(() => {
    onDoneRef.current = onDone
  })

  // Un nouveau mot à chaque apparition de l'overlay.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const word = useMemo(() => pick(SUCCESS_WORDS), [kind, message])

  useEffect(() => {
    if (kind === null) return
    const success = kind === 'success'
    sfx(success ? 'correct' : 'wrong')

    // Le jeu dit peut-être déjà sa propre phrase de réussite ou d'erreur.
    const maxMs = success ? SUCCESS_MAX_MS : RETRY_MAX_MS
    const { remaining, elapsed, sinceEnd } = speechState()
    const gameLineFits = remaining > 0 && remaining <= maxMs && elapsed <= GAME_LINE_MS
    let voice: Promise<unknown> = Promise.resolve()
    let voiceTimer: number | undefined
    if (gameLineFits) {
      // On suit la voix réelle : un clip encore en chargement finit un peu plus tard.
      voice = new Promise<void>((resolve) => {
        const listen = (): void => {
          const left = speechState().remaining
          if (left > 0 && left <= maxMs) {
            voiceTimer = window.setTimeout(listen, Math.max(LISTEN_STEP_MS, left))
          } else resolve()
        }
        listen()
      })
    } else if (success && (remaining > 0 || sinceEnd > JUST_SPOKEN_MS)) {
      voice = say(uiEntry(message === undefined ? word.clip : 'ui.bravo'))
    }

    let finished = false
    const finish = (): void => {
      if (finished) return
      finished = true
      onDoneRef.current()
    }
    let minTimer: number | undefined
    const minShown = new Promise((resolve) => {
      minTimer = window.setTimeout(resolve, success ? SUCCESS_MS : RETRY_MS)
    })
    void Promise.all([minShown, voice]).then(finish)
    const maxTimer = window.setTimeout(finish, maxMs)

    const openedAt = performance.now()
    skipRef.current = () => {
      if (performance.now() - openedAt >= SKIP_GUARD_MS) finish()
    }
    return () => {
      finished = true
      window.clearTimeout(voiceTimer)
      window.clearTimeout(minTimer)
      window.clearTimeout(maxTimer)
    }
  }, [kind, message, word])

  if (kind === null) return null

  return (
    <div
      className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center p-6"
      role="status"
      aria-live="polite"
    >
      {/* Appui n'importe où sous la barre du jeu : on passe à la suite. */}
      <button
        type="button"
        aria-label="Continuer"
        onClick={() => skipRef.current()}
        className="pointer-events-auto absolute inset-x-0 top-24 bottom-0 cursor-default"
      />
      {kind === 'success' ? (
        <div className="animate-pop relative rounded-card bg-white px-10 py-7 text-center shadow-card">
          {SPARKLES.map((s, i) => (
            <span
              key={i}
              aria-hidden="true"
              className="animate-pop absolute text-2xl"
              style={{ ...s.style, animationDelay: `${s.delay}s` }}
            >
              ✨
            </span>
          ))}
          <div aria-hidden="true" className="text-6xl">🎉</div>
          <div className="mt-2 text-3xl font-extrabold text-leaf-deep">{message ?? word.label}</div>
        </div>
      ) : (
        <div className="animate-shake-soft relative rounded-card bg-white px-10 py-7 text-center shadow-card">
          <div aria-hidden="true" className="text-6xl">💪</div>
          <div className="mt-2 text-3xl font-extrabold text-ink">Presque !</div>
          {message && (
            <div className="mt-1 text-lg font-semibold text-ink-soft">{message}</div>
          )}
        </div>
      )}
    </div>
  )
}
