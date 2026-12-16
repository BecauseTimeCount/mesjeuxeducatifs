import type { CSSProperties, ReactNode } from 'react'
import { CUT_AT } from './logic'
import type { Cover, Raft } from './logic'

// ============================================================
// Le lagon : le radeau, sa voile, le ponton.
// Présentation seule — index.tsx décide de ce qui s'y passe.
// Les places se règlent sur la taille du lagon (unités cqw/cqh) :
// un radeau de 10 planches de 10 tient sur un petit téléphone.
// ============================================================

/** Durée de l'embarquement, quel que soit le nombre de passagers (ENGINE.md : 0,7 s au plus). */
export const BOARD_MS = 650

/** Ce que montre le lagon à un instant donné. */
export interface SceneView {
  /** Places de chaque planche posée. */
  planks: readonly number[]
  /** Radeau livré monté : ses planches ne viennent pas se poser une à une. */
  assembled?: boolean
  /** Ce qui est écrit sur la voile : « 3 × 8 ». */
  sail: string
  cover?: Cover
  /** Passagers assis, planche après planche. */
  seated?: number
  /** Les places libres clignotent. */
  blink?: boolean
  /** Planche éclairée pendant qu'on compte. */
  lit?: number
  /** Nombre de planches dont le total s'affiche au bout : 4, 8, 12… */
  counted?: number
  /** Nombre de planches affiché au bord. */
  labelled?: boolean
  cut?: boolean
  /** Modèle à suivre, en pointillés. */
  ghost?: readonly number[]
  /** Passagers sur le ponton. */
  waiting?: number
  /** Ils voudraient monter : plus de place. */
  stranded?: boolean
  /** Un fanion au mât : calcul réussi du premier coup. */
  pennant?: boolean
  motion?: 'turn' | 'leave'
}

/** Keyframes locales du jeu — montées UNE fois dans le composant. */
export function ParStyles() {
  return (
    <style>{`
@keyframes par-waves { to { background-position: 120px 0; } }
@keyframes par-float { 50% { transform: translateY(4px) rotate(0.6deg); } }
@keyframes par-arrive { from { transform: translateX(-110cqw); } }
@keyframes par-lay { from { transform: translateY(36px); opacity: 0; } }
@keyframes par-blink { 50% { opacity: 0.3; } }
.par-waves {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='44'%3E%3Cpath d='M8 14q9-8 18 0t18 0M66 34q9-8 18 0t18 0' fill='none' stroke='white' stroke-opacity='.45' stroke-width='3' stroke-linecap='round'/%3E%3C/svg%3E");
  animation: par-waves 9s linear infinite;
}
.par-float { animation: par-float 4s ease-in-out infinite; }
.par-arrive { animation: par-arrive 0.7s cubic-bezier(0.2, 0.7, 0.3, 1) backwards; }
.par-leave { transform: translateX(120cqw); transition: transform 1s cubic-bezier(0.6, 0, 0.9, 0.5); }
.par-turn { transform: translateY(var(--drop)) rotate(90deg); transition: transform 0.6s cubic-bezier(0.4, 0, 0.2, 1); }
.par-lay { animation: par-lay 0.28s cubic-bezier(0.2, 0.8, 0.3, 1.2) backwards; }
.par-blink { animation: par-blink 0.7s ease-in-out infinite; }
`}</style>
  )
}

/** Le fanion : hissé au mât du radeau et sur le tableau. */
export const PENNANT_SHAPE = 'polygon(0 0, 100% 0, 84% 50%, 100% 100%, 0 100%)'

function range(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i)
}

interface PlankProps {
  seats: number
  emoji?: string
  /** Passagers assis sur cette planche. */
  seated?: number
  /** Retard d'un passager à l'autre, et de la planche entière (ms). */
  stagger?: number
  delay?: number
  covered?: boolean
  blink?: boolean
  lit?: boolean
  ghost?: boolean
  children?: ReactNode
}

/** Une planche et ses places ; la taille d'une place vient de `--t`, posée par le parent. */
function Plank({
  seats,
  emoji,
  seated = 0,
  stagger = 0,
  delay = 0,
  covered = false,
  blink = false,
  lit = false,
  ghost = false,
  children,
}: PlankProps) {
  const background = ghost
    ? undefined
    : covered
      ? 'repeating-linear-gradient(90deg, #ff9d8f 0 16px, #fff3e6 16px 32px)'
      : 'linear-gradient(#e6bd80, #cf9c58)'
  return (
    <div
      className={`relative flex w-max rounded-[9px] transition-[filter,transform] duration-200 ${
        ghost ? 'outline-2 -outline-offset-2 outline-white outline-dashed' : 'shadow-[0_2px_0_rgba(30,58,76,0.22)]'
      } ${lit ? 'scale-105 brightness-110' : ''}`}
      style={{ background }}
    >
      {range(seats).map((i) => {
        const free = i >= seated
        return (
          <span
            key={i}
            className="grid place-items-center *:col-start-1 *:row-start-1"
            style={{ width: 'var(--t)', height: 'var(--t)' }}
          >
            {!covered && !ghost && (
              <span
                className={`h-3/4 w-3/4 rounded-full shadow-[inset_0_2px_3px_rgba(30,58,76,0.2)] ${
                  blink && free ? 'par-blink bg-coral' : 'bg-white/45'
                }`}
              />
            )}
            {!free && (
              <span
                className="animate-pop leading-none"
                style={{ fontSize: 'calc(var(--t) * 0.68)', animationDelay: `${delay + i * stagger}ms` }}
              >
                {emoji}
              </span>
            )}
          </span>
        )
      })}
      {children}
    </div>
  )
}

/** Étiquette encre au bord du radeau ; `fit` : pas plus haute que sa planche. */
function Tag({ className, fit, children }: { className: string; fit?: boolean; children: ReactNode }) {
  return (
    <span
      className={`absolute grid h-6 min-w-6 place-items-center rounded-full bg-ink px-1.5 text-sm leading-none font-extrabold text-white ${className}`}
      style={
        fit
          ? { height: 'min(24px, calc(var(--t) + 2px))', fontSize: 'min(14px, calc(var(--t) * 0.9))' }
          : undefined
      }
    >
      {children}
    </span>
  )
}

/** Voile et coupure : la hauteur que les planches n'ont pas. */
const SAIL = 'min(40px, 18cqh)'
const CUT_PX = 16

interface RaftSceneProps {
  view: SceneView
  emoji: string
  /** Le plus grand radeau à loger : il fixe la taille des places. */
  room: Raft
  /** Change à chaque radeau : le nouveau arrive du large. */
  shipKey: number
  tools?: ReactNode
}

export function RaftScene({ view, emoji, room, shipKey, tools }: RaftSceneProps) {
  const { planks, ghost = [], seated = 0, counted = 0, waiting = 0, cover = 'none' } = view
  const rows = range(Math.max(planks.length, ghost.length)).map((i) => {
    const before = planks.slice(0, i).reduce((sum, n) => sum + n, 0)
    const size = planks[i] ?? ghost[i]
    return { i, size, before, real: i < planks.length }
  })
  const blocks = view.cut ? [rows.slice(0, CUT_AT), rows.slice(CUT_AT)] : [rows]
  // Pendant qu'on compte, chaque planche se remplit à son tour ; sinon, tout le radeau d'un trait.
  const stagger = view.lit === undefined ? BOARD_MS / Math.max(seated, 1) : 30
  const taken = `${SAIL} - ${view.cut ? 8 + CUT_PX : 8}px`
  const style = {
    '--t': `min(64px, calc(100cqw / ${room.seats}), calc((100cqh - ${taken}) / ${room.rows} - 3px))`,
    // Un radeau qui tourne reste juste sous sa voile.
    '--drop': `calc(var(--t) * ${(Math.max(0, ...planks) - planks.length) / 2})`,
  } as CSSProperties

  return (
    <div
      className="relative min-h-[250px] w-full flex-1 overflow-hidden rounded-card shadow-card landscape:max-h-[640px] landscape:min-h-[216px]"
      style={{ background: 'linear-gradient(#cfeafc 0 15%, #8fe0da 15.2%, #4fc9c0 62%, #2fb3ab)' }}
    >
      <svg className="absolute top-[calc(15%-30px)] right-5 w-28" viewBox="0 0 120 46" aria-hidden="true">
        <path d="M6 40q22-30 48-20 12-14 30-4 22 2 30 24z" fill="#58c472" />
        <path d="M0 40h120q-8 6-60 6T0 40z" fill="#f7e8d0" />
        <path d="M84 18V4M84 4l15 5-15 5z" stroke="#1e3a4c" strokeWidth="2" fill="#ff7866" />
      </svg>
      <div aria-hidden="true" className="par-waves absolute inset-x-0 top-[18%] bottom-0" />

      <div
        className="absolute top-1.5 right-[78px] bottom-14 left-9 flex items-center justify-center"
        style={{ containerType: 'size' }}
      >
        <div key={shipKey} className="par-arrive">
          <div className={view.motion === 'leave' ? 'par-leave' : ''}>
            <div className="par-float flex flex-col items-center">
              <div
                className={`relative mb-1.5 flex w-max items-center rounded-l-md rounded-r-2xl border-l-[6px] border-coral bg-white pr-4 pl-3 font-extrabold whitespace-nowrap text-ink shadow-card ${
                  view.sail.length > 12 ? 'text-base' : 'text-2xl'
                }`}
                style={{ height: SAIL }}
              >
                {view.sail}
                {view.pennant && (
                  <span
                    aria-hidden="true"
                    className="animate-pop absolute -top-1 -right-5 h-5 w-7 bg-sun"
                    style={{ clipPath: PENNANT_SHAPE }}
                  />
                )}
              </div>
              {rows.length === 0 ? (
                <div className="rounded-bubble border-4 border-dashed border-white/85 bg-white/30 px-5 py-6 text-center text-base font-extrabold text-lagoon-900">
                  Pose tes planches !
                </div>
              ) : (
                <div
                  className={`flex flex-col ${view.motion === 'turn' ? 'par-turn' : ''}`}
                  style={{ ...style, gap: CUT_PX }}
                >
                  {blocks.map((block, b) => (
                    <div key={b} className="relative flex flex-col items-start gap-[3px]">
                      {block.map(({ i, size, before, real }) => (
                        <div key={`${i}-${size}-${real ? 'planche' : 'modele'}`} className={real && !view.assembled ? 'par-lay' : ''}>
                          <Plank
                            seats={size}
                            ghost={!real}
                            emoji={emoji}
                            seated={real ? Math.min(Math.max(seated - before, 0), size) : 0}
                            stagger={stagger}
                            delay={view.lit === undefined ? before * stagger : 0}
                            covered={cover === 'all' || (cover === 'partly' && i > 0)}
                            blink={view.blink}
                            lit={view.lit === i}
                          >
                            {i < counted && (
                              <Tag fit className="animate-pop top-1/2 left-full ml-1.5 -translate-y-1/2">
                                {before + size}
                              </Tag>
                            )}
                          </Plank>
                        </div>
                      ))}
                      {(view.labelled || view.cut) && (
                        <Tag className="top-1/2 right-full mr-1.5 -translate-y-1/2">{block.length}</Tag>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {tools && (
        <div className="absolute top-1/2 right-2 flex -translate-y-1/2 flex-col gap-2">{tools}</div>
      )}

      <div
        className="absolute inset-x-0 bottom-0 flex h-12 items-center justify-center border-t-[5px]"
        style={{ background: 'linear-gradient(#d8a768, #b98548)', borderColor: '#eac48d' }}
      >
        {waiting > 0 && (
          <div
            key={view.stranded ? 'a-quai' : 'attend'}
            className={`flex items-center gap-0.5 ${view.stranded ? 'animate-shake-soft' : ''}`}
          >
            <span className="mr-1 rounded-full bg-white px-3 text-xl leading-8 font-extrabold text-ink">
              {waiting}
            </span>
            {range(Math.min(waiting, 8)).map((i) => (
              <span key={i} aria-hidden="true" className="text-xl leading-none">
                {emoji}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/** Une planche de la réserve : son nombre de places, écrit et dessiné. */
export function PlankButton({ seats, onAdd }: { seats: number; onAdd: () => void }) {
  return (
    <button
      type="button"
      onClick={onAdd}
      aria-label={`Poser une planche de ${seats} places`}
      className="tap-target card flex w-full items-center justify-center gap-2 px-2 transition-transform active:scale-95"
      style={{ containerType: 'inline-size' }}
    >
      <span className="text-2xl font-extrabold text-ink">{seats}</span>
      <span
        aria-hidden="true"
        style={{ '--t': `min(26px, calc((100cqw - 44px) / ${seats}))` } as CSSProperties}
      >
        <Plank seats={seats} />
      </span>
    </button>
  )
}

/** Un outil du radeau, posé sur le lagon. */
export function ToolButton({
  emoji,
  label,
  name,
  onUse,
  disabled = false,
}: {
  emoji: string
  label: string
  /** Nom complet lu par les lecteurs d'écran. */
  name: string
  onUse: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onUse}
      disabled={disabled}
      aria-label={name}
      className="tap-target flex h-16 w-16 flex-col items-center justify-center gap-0.5 rounded-bubble bg-white shadow-card transition-transform active:scale-95 disabled:opacity-40"
    >
      <span aria-hidden="true" className="text-2xl leading-none">
        {emoji}
      </span>
      <span className="text-xs leading-none font-extrabold text-ink">{label}</span>
    </button>
  )
}
