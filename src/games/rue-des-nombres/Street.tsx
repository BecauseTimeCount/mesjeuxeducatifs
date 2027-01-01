import type { ReactNode } from 'react'
import { NUMBERS, wordOf } from './logic'
import type { Cell, Cells, NumberWord } from './logic'

// ============================================================
// La rue, ses maisons et les mots de leurs pancartes.
// Présentation seule — index.tsx décide de ce qui s'y passe.
// La maison n a n fenêtres, rangées par cinq : le mot, le chiffre
// et la quantité se voient ensemble.
// ============================================================

/** Durée d'allumage, quel que soit le nombre de fenêtres (ENGINE.md : 0,7 s au plus). */
export const LIGHT_MS = 650

/** Un habitant et une couleur de façade par maison. */
const FOLK = ['🦊', '🐰', '🐻', '🐱', '🐶', '🐸', '🐼', '🐷', '🐥', '🐭'] as const
const WALLS = [
  '#ff7866', '#5ab8f5', '#58c472', '#ffc94d', '#9b7ede',
  '#ef6f9c', '#14a098', '#f0954a', '#7c9cf0', '#c98bd8',
] as const

const PER_ROW = 5

/** Keyframes locales du jeu — montées UNE fois dans le composant. */
export function RdnStyles() {
  return (
    <style>{`
@keyframes rdn-light { from { opacity: 0; transform: scale(0.4); } 60% { transform: scale(1.25); } }
@keyframes rdn-twinkle { 50% { opacity: 0.25; } }
@keyframes rdn-ghost { 50% { transform: translateY(-3px); opacity: 0.75; } }
.rdn-light { animation: rdn-light 0.3s ease-out backwards; transform-box: fill-box; transform-origin: center; }
.rdn-night {
  background:
    radial-gradient(60% 50% at 50% 100%, rgba(255, 160, 120, 0.55), transparent 70%),
    linear-gradient(#232a5c, #5a4a8f 70%, #a3699c);
}
.rdn-twinkle { animation: rdn-twinkle 3s ease-in-out infinite; }
.rdn-ghost { animation: rdn-ghost 2.2s ease-in-out infinite; }
`}</style>
  )
}

const STARS = [
  [6, 14], [17, 30], [29, 10], [43, 22], [58, 8], [70, 26], [82, 12], [93, 32],
] as const

/** Le ciel du soir derrière les maisons. */
export function NightSky({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rdn-night relative overflow-hidden rounded-card shadow-card ${className}`}>
      {STARS.map(([left, top], i) => (
        <span
          key={left}
          aria-hidden="true"
          className="rdn-twinkle absolute h-1 w-1 rounded-full bg-white"
          style={{ left: `${left}%`, top: `${top}%`, animationDelay: `${i * 0.4}s` }}
        />
      ))}
      {children}
    </div>
  )
}

export interface HouseProps {
  n: number
  /** Fenêtres allumées, habitants visibles. */
  on: boolean
  /** Les fenêtres s'allument une à une (maison qu'on vient d'écrire). */
  lighting?: boolean
  garden?: boolean
  star?: boolean
  /** Ce qui est écrit sur le toit : le chiffre, ou « ? » pendant la dictée. */
  plate?: string
  className?: string
}

export function House({ n, on, lighting, garden, star, plate, className }: HouseProps) {
  const wall = WALLS[(n - 1) % WALLS.length]
  const folk = FOLK[(n - 1) % FOLK.length]
  const rows = Math.ceil(n / PER_ROW)
  return (
    <svg viewBox="0 0 220 200" className={className} aria-hidden="true">
      <ellipse cx="110" cy="192" rx="106" ry="9" fill="#1b2148" opacity="0.5" />
      <rect x="160" y="22" width="18" height="40" rx="3" fill="#8a5a5a" />
      <path d="M12 84 L110 14 L208 84 Z" fill="#6b3f54" stroke="#4c2b40" strokeWidth="4" strokeLinejoin="round" />
      <rect x="24" y="82" width="172" height="108" rx="6" fill={wall} />
      {!on && <rect x="24" y="82" width="172" height="108" rx="6" fill="#1b2148" opacity="0.55" />}
      {plate !== undefined && (
        <>
          <circle cx="110" cy="56" r="23" fill="#fdf6ec" stroke="#4c2b40" strokeWidth="4" />
          <text x="110" y="67" textAnchor="middle" fontSize="31" fontWeight="800" fill="#1e3a4c">
            {plate}
          </text>
        </>
      )}
      {Array.from({ length: n }, (_, i) => {
        const row = Math.floor(i / PER_ROW)
        const inRow = Math.min(PER_ROW, n - row * PER_ROW)
        const x = 110 + ((i % PER_ROW) - (inRow - 1) / 2) * 33 - 14
        const y = rows === 1 ? 100 : 90 + row * 31
        return (
          <g key={i}>
            <rect x={x} y={y} width="28" height="27" rx="5" fill="#2b3160" stroke="#fdf6ec" strokeWidth="2.5" />
            {on && (
              <g
                className={lighting ? 'rdn-light' : undefined}
                style={lighting ? { animationDelay: `${(i * (LIGHT_MS - 300)) / n}ms` } : undefined}
              >
                <rect x={x} y={y} width="28" height="27" rx="5" fill="#ffe08a" stroke="#fff6d6" strokeWidth="2.5" />
                <text x={x + 14} y={y + 21} textAnchor="middle" fontSize="19">
                  {folk}
                </text>
              </g>
            )}
          </g>
        )
      })}
      <path d="M94 190 V166 Q94 154 110 154 Q126 154 126 166 V190 Z" fill={on ? '#ffe08a' : '#3b2540'} stroke="#4c2b40" strokeWidth="3" />
      {garden && (
        <text x="110" y="190" textAnchor="middle" fontSize="24">
          {'🌷🌼      🌼🌷'}
        </text>
      )}
      {star && (
        <text x="110" y="28" textAnchor="middle" fontSize="36">
          ⭐
        </text>
      )}
    </svg>
  )
}

/** La rue entière : chaque maison ouvre sa fiche. */
export function Street({ lit, onOpen }: { lit: Readonly<Record<number, number>>; onOpen: (n: number) => void }) {
  return (
    <NightSky className="w-full p-2">
      <div className="relative grid grid-cols-5 gap-x-0.5 gap-y-1">
        {NUMBERS.map((n) => {
          const level = lit[n] ?? 0
          return (
            <button
              key={n}
              type="button"
              onClick={() => onOpen(n)}
              aria-label={`Maison ${n}${level > 0 ? ', allumée' : ', éteinte'}`}
              className="tap-target flex flex-col items-center rounded-xl transition-transform active:scale-95"
            >
              <House n={n} on={level > 0} garden={level > 1} star={level > 2} className="w-full" />
              <span className="text-lg leading-none font-extrabold text-white">{n}</span>
              <span className="text-xs leading-tight font-bold text-sun sm:text-base">
                {level > 0 ? spelled(wordOf(n)) : '· · ·'}
              </span>
            </button>
          )
        })}
      </div>
    </NightSky>
  )
}

function spelled(word: NumberWord): string {
  return word.pieces.map((p) => p.text).join('')
}

/** Le mot modèle : ses morceaux, et ses lettres fantômes en pointillés. */
export function WordModel({ word }: { word: NumberWord }) {
  return (
    <div className="flex items-end justify-center gap-1.5" role="img" aria-label={spelled(word)}>
      {word.pieces.map((p, i) => {
        const ghost = p.sound === null
        return (
          <span
            key={i}
            className="animate-pop flex flex-col items-center"
            style={{ animationDelay: `${i * 0.12}s` }}
          >
            <span aria-hidden="true" className={`h-7 text-xl leading-7 ${ghost ? 'rdn-ghost' : ''}`}>
              {ghost ? '👻' : ''}
            </span>
            <span
              className={`rounded-xl px-2 pb-1 text-5xl leading-tight font-extrabold sm:text-6xl ${
                ghost
                  ? 'border-3 border-dashed border-grape bg-grape/10 text-grape'
                  : 'border-b-4 border-sun-deep bg-sun/20 text-ink'
              }`}
            >
              {p.text}
            </span>
          </span>
        )
      })}
    </div>
  )
}

interface SignCellsProps {
  cells: Cells
  /** Le mot en clair dans les cases, après deux essais. */
  hint?: readonly string[]
  /** Ligne libre : pas de cases vides à compter. */
  counted: boolean
  done: boolean
  onRemove: (index: number) => void
}

/** La pancarte de la maison : une case par lettre, ou une ligne libre. */
export function SignCells({ cells, hint, counted, done, onRemove }: SignCellsProps) {
  return (
    <div className="flex min-h-16 items-center justify-center gap-1.5">
      {cells.map((cell, i) =>
        cell ? (
          <LetterCell key={`${i}-${cell.text}-${cell.fixed}`} cell={cell} done={done} onRemove={() => onRemove(i)} />
        ) : (
          <span
            key={`${i}-vide`}
            className="flex h-16 min-w-11 flex-1 items-center justify-center rounded-xl border-3 border-dashed border-ink-soft/40 bg-white text-4xl font-extrabold text-ink-soft/45 sm:min-w-14 sm:flex-none sm:px-2"
          >
            {hint?.[i]}
          </span>
        ),
      )}
      {!counted && !done && (
        <span aria-hidden="true" className="h-12 w-1.5 animate-pulse rounded-full bg-grape" />
      )}
    </div>
  )
}

function LetterCell({ cell, done, onRemove }: { cell: Cell; done: boolean; onRemove: () => void }) {
  const solid = cell.fixed || done
  return (
    <button
      type="button"
      onClick={onRemove}
      disabled={solid}
      aria-label={solid ? cell.text : `Enlever ${cell.text}`}
      className={`animate-pop flex h-16 min-w-9 flex-1 items-center justify-center rounded-xl border-b-4 text-4xl font-extrabold sm:min-w-14 sm:flex-none sm:px-2 ${
        solid ? 'border-leaf bg-leaf/15 text-leaf-deep' : 'border-ink/20 bg-white text-ink shadow-pressed'
      }`}
    >
      {cell.text}
    </button>
  )
}
