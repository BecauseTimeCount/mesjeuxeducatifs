import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { artUrl, decorFor } from '@/content/art.manifest'
import { say, sfx, unlockAudio } from '@/engine/audio'
import { gget } from '@/engine/storage'
import { markBreakSuggested, shouldSuggestBreak, touchSession } from '@/engine/session'
import type { GameMeta } from '@/engine/types'
import { BreakRitual } from '@/ui/BreakRitual'
import { uiEntry } from '@/ui/corpus'

export interface GameShellProps {
  meta: GameMeta
  /** Slot libre à droite de la barre (étoiles, score, ProgressDots…) */
  hud?: ReactNode
  /** Si fourni : bouton 🔊🔁 « réécouter la consigne » dans la barre */
  onReplayInstruction?: () => void
  /**
   * À fournir PENDANT une explication d'erreur qui verrouille le jeu : le
   * bouton ⏭️ « passer » remplace alors 🔊🔁. La première explication d'une
   * visite s'écoute en entier ; le bouton n'apparaît qu'à partir de la suivante.
   */
  onSkip?: () => void
  children: ReactNode
}

const BREAK_CHECK_MS = 60_000

/**
 * Chrome standard de TOUT jeu v2 : barre haute compacte (retour #/,
 * icône + titre, hud, réécoute), déblocage audio au premier pointerdown,
 * touchSession() au montage, et rituel de pause au-delà de ~15 min.
 */
export function GameShell({ meta, hud, onReplayInstruction, onSkip, children }: GameShellProps) {
  const [breakOpen, setBreakOpen] = useState(false)
  const [decorUrl, setDecorUrl] = useState<string | null>(null)
  /** Une explication est déjà allée à son terme pendant cette visite. */
  const [explained, setExplained] = useState(false)
  const explaining = onSkip !== undefined
  const wasExplaining = useRef(false)

  useEffect(() => {
    if (wasExplaining.current && !explaining) setExplained(true)
    wasExplaining.current = explaining
  }, [explaining])

  useEffect(() => {
    touchSession()
    const unlock = (): void => unlockAudio()
    document.addEventListener('pointerdown', unlock, { once: true })
    return () => document.removeEventListener('pointerdown', unlock)
  }, [])

  // Décor illustré du jeu (chantier V3) derrière le flag visuel artV3.
  useEffect(() => {
    let cancelled = false
    void gget<boolean>('artV3').then((v) => {
      if (cancelled || !v) return
      const decor = decorFor(meta.island, meta.id)
      if (decor) setDecorUrl(artUrl(decor))
    })
    return () => {
      cancelled = true
    }
  }, [meta.island, meta.id])

  useEffect(() => {
    const check = (): void => {
      if (shouldSuggestBreak()) {
        markBreakSuggested()
        setBreakOpen(true)
        void say(uiEntry('ui.fin-session'))
      }
    }
    check()
    const id = window.setInterval(check, BREAK_CHECK_MS)
    return () => window.clearInterval(id)
  }, [])

  return (
    <div className="game-surface flex min-h-dvh flex-col">
      {decorUrl && (
        /* Voile crème appuyé : le décor reste une ambiance, jamais une gêne de lecture. */
        <div
          aria-hidden
          className="fixed inset-0 -z-10"
          style={{
            backgroundImage: `linear-gradient(rgba(253, 246, 236, 0.9), rgba(253, 246, 236, 0.78)), url(${decorUrl})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        />
      )}
      {/* Sous 520 px, barre compacte : sans elle, le bouton 🔊🔁 sort de l'écran des téléphones. */}
      <header className="flex items-center gap-2 px-3 py-2 sm:px-5 sm:py-3">
        <a
          href="#/"
          onClick={() => sfx('tap')}
          aria-label="Retour à mes jeux"
          className="tap-target flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-white px-4 text-base font-extrabold text-ink shadow-card transition-transform active:scale-95 max-[520px]:px-0"
        >
          <span aria-hidden="true" className="text-2xl">⬅️</span>
          <span className="max-[520px]:hidden">Mes jeux</span>
        </a>

        <div className="flex min-w-0 flex-1 items-center justify-center gap-2">
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xl sm:h-11 sm:w-11 sm:text-2xl"
            style={{ background: `${meta.accent}22` }}
          >
            {meta.icon}
          </span>
          <h1 className={`truncate text-lg font-extrabold text-ink sm:text-xl ${hud ? 'max-[520px]:sr-only' : ''}`}>
            {meta.title}
          </h1>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {hud}
          {onSkip && explained ? (
            <button
              type="button"
              onClick={() => {
                sfx('tap')
                onSkip()
              }}
              aria-label="Passer l'explication"
              className="tap-target animate-pop flex h-16 w-16 items-center justify-center rounded-full bg-white text-2xl shadow-card transition-transform active:scale-95"
            >
              <span aria-hidden="true">⏭️</span>
            </button>
          ) : onReplayInstruction && (
            <button
              type="button"
              onClick={() => {
                sfx('tap')
                onReplayInstruction()
              }}
              aria-label="Réécouter la consigne"
              className="tap-target relative flex h-16 w-16 items-center justify-center rounded-full bg-white text-2xl shadow-card transition-transform active:scale-95"
            >
              <span aria-hidden="true">🔊</span>
              <span aria-hidden="true" className="absolute -top-1 -right-1 text-sm">🔁</span>
            </button>
          )}
        </div>
      </header>

      <main className="flex min-w-0 flex-1 flex-col">{children}</main>

      <BreakRitual
        open={breakOpen}
        onContinue={() => setBreakOpen(false)}
        onLeave={() => {
          window.location.hash = '#/'
        }}
      />
    </div>
  )
}
