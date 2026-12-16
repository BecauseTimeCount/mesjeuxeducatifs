import type { ReactNode } from 'react'
import { tapBoard } from './logic'
import type { Board, CavItem, Frame, Piece, Step } from './logic'

// ============================================================
// T4 et T5 : le panier compté en boîtes de dix.
// Présentation pure — le plateau et l'étape de l'explication
// vivent dans index.tsx, les règles dans logic.ts.
// ============================================================

/** lit : dans le calcul ; dim : pas encore ; gone : parti avec le singe. */
type Look = 'lit' | 'dim' | 'gone'

const LOOK_CLASS: Readonly<Record<Look, string>> = {
  lit: 'animate-pop',
  dim: 'opacity-35',
  gone: 'opacity-30',
}

function range(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i)
}

function Cross() {
  return (
    <span className="absolute inset-0 flex items-center justify-center text-lg font-extrabold text-ink">
      ✖
    </span>
  )
}

// ---------- Les pièces ----------

/** Une boîte de dix fermée. `small` : plus petite sur téléphone, où il peut y en avoir neuf. */
export function TenBox({ look = 'lit', small = false }: { look?: Look; small?: boolean }) {
  const size = small ? 'px-2 py-1 text-xl sm:px-3 sm:py-1.5 sm:text-2xl' : 'px-3 py-1.5 text-2xl'
  return (
    <span
      className={`relative inline-flex items-center justify-center gap-0.5 rounded-bubble font-extrabold text-ink ${size} ${LOOK_CLASS[look]}`}
      style={{ background: 'rgba(255, 201, 77, 0.45)', border: '3px solid var(--color-sun-deep)' }}
      role="img"
      aria-label="Une boîte de dix"
    >
      <span aria-hidden="true">✨</span>10
      {look === 'gone' && <Cross />}
    </span>
  )
}

interface UnitsProps {
  cells: readonly Look[]
  emoji: string
  /** Places dessinées, vides comprises. */
  slots?: number
  /** Les objets à toucher sont plus gros que ceux à regarder. */
  big?: boolean
}

/** Des objets hors boîte, rangés par cinq pour être vus d'un coup d'œil. */
function Units({ cells, emoji, slots = 0, big = false }: UnitsProps) {
  const size = big ? 'h-11 w-11 text-3xl' : 'h-6.5 w-6.5 text-xl sm:h-8 sm:w-8 sm:text-2xl'
  return (
    <span className="grid grid-cols-5 gap-1" aria-hidden="true">
      {cells.map((look, i) => (
        <span
          key={`${look}-${i}`}
          className={`relative flex items-center justify-center leading-none ${size} ${LOOK_CLASS[look]}`}
        >
          {emoji}
          {look === 'gone' && <Cross />}
        </span>
      ))}
      {range(Math.max(0, slots - cells.length)).map((i) => (
        <span
          key={`vide-${i}`}
          className={`rounded-full border-2 border-dashed border-ink-soft/25 ${size}`}
        />
      ))}
    </span>
  )
}

/** Les boîtes ouvertes : dix places chacune, les vides montrent ce qui manque. */
function OpenBoxes({ cells, emoji, big }: Omit<UnitsProps, 'slots'>) {
  return range(Math.ceil(cells.length / 10)).map((i) => (
    <span
      key={i}
      className="inline-flex rounded-b-2xl p-1.5"
      style={{
        background: 'rgba(255, 201, 77, 0.18)',
        border: '3px solid var(--color-sun-deep)',
        borderTop: 'none',
      }}
    >
      <Units cells={cells.slice(i * 10, i * 10 + 10)} emoji={emoji} slots={10} big={big} />
    </span>
  ))
}

function looks(lit: number, dim = 0, gone = 0): Look[] {
  return [
    ...range(lit).map((): Look => 'lit'),
    ...range(dim).map((): Look => 'dim'),
    ...range(gone).map((): Look => 'gone'),
  ]
}

// ---------- La scène : déplacer ou regarder ----------

export interface BoxSceneProps {
  item: CavItem
  /** Le plateau en cours (déplacer) ou celui de départ (regarder). */
  board: Board
  emoji: string
  /** Absent quand il n'y a rien à déplacer. */
  onTap?: (piece: Piece) => void
}

export function BoxScene({ item, board, emoji, onTap }: BoxSceneProps) {
  const adding = item.op === 'add'
  const boxMoves = onTap !== undefined && tapBoard(item.op, board, 'box') !== null
  const unitMoves = onTap !== undefined && tapBoard(item.op, board, 'unit') !== null
  const opens = !adding && board.moreBoxes === 0

  /** Des boîtes fermées ; chacune est un bouton quand elle peut bouger. */
  const boxes = (count: number): ReactNode =>
    range(count).map((i) =>
      boxMoves ? (
        <button
          key={i}
          type="button"
          onClick={() => onTap?.('box')}
          aria-label={adding ? 'Mettre la boîte dans le panier' : opens ? 'Ouvrir la boîte' : 'Donner la boîte au singe'}
          // Seules les boîtes peuvent bouger : on le montre.
          className={`tap-target flex items-center justify-center rounded-bubble transition-transform active:scale-90 ${unitMoves ? '' : 'animate-pulse-glow'}`}
        >
          <TenBox />
        </button>
      ) : (
        <TenBox key={i} small />
      ),
    )

  /** Les objets seuls : un seul grand bouton, un appui en déplace un. */
  const units = (content: ReactNode): ReactNode =>
    unitMoves ? (
      <button
        type="button"
        onClick={() => onTap?.('unit')}
        aria-label={adding ? 'Mettre un objet dans le panier' : 'Donner un objet au singe'}
        className="tap-target flex items-center justify-center rounded-bubble transition-transform active:scale-95"
      >
        {content}
      </button>
    ) : (
      content
    )

  const sum = (
    <p className="text-3xl font-extrabold text-ink">
      {item.a} <span aria-hidden="true">{adding ? '+' : '−'}</span>
      <span className="sr-only">{adding ? 'plus' : 'moins'}</span> {item.b}
    </p>
  )

  const basketClass =
    'flex min-h-[84px] w-full flex-wrap items-center justify-center gap-1.5 rounded-card bg-white/60 p-2 ring-2 ring-sun-deep/40'

  if (adding) {
    const waiting = board.moreBoxes + board.moreUnits > 0
    return (
      <div className="flex w-full flex-col items-center gap-2">
        {sum}
        <div className={basketClass}>
          <span className="text-3xl" aria-hidden="true">🧺</span>
          {range(board.boxes).map((i) => (
            <TenBox key={i} small />
          ))}
          <OpenBoxes cells={looks(board.units)} emoji={emoji} />
        </div>
        {waiting && (
          <>
            <p className="text-sm font-extrabold text-ink-soft">et encore…</p>
            <div className="card flex w-full flex-wrap items-center justify-center gap-2 p-2">
              {boxes(board.moreBoxes)}
              {board.moreUnits > 0 &&
                units(<Units cells={looks(board.moreUnits)} emoji={emoji} big={unitMoves} />)}
            </div>
          </>
        )}
      </div>
    )
  }

  const due = board.moreBoxes * 10 + board.moreUnits
  const given = item.b - due
  return (
    <div className="flex w-full flex-col items-center gap-2">
      {sum}
      <div className="flex min-h-16 w-full items-center justify-center gap-2 rounded-card bg-white/60 p-2">
        <span className={`text-4xl ${due === 0 ? 'animate-wiggle' : 'animate-floaty'}`} aria-hidden="true">
          🐒
        </span>
        <span className="card shrink-0 px-3 py-1.5 text-base font-extrabold text-ink">
          {due === 0 ? 'Merci !' : (
            <>
              Il chipe {item.b} <span aria-hidden="true">{emoji}</span>
            </>
          )}
        </span>
        {given > 0 && (
          <span className="flex flex-wrap items-center gap-1">
            {range(Math.floor(given / 10)).map((i) => (
              <TenBox key={i} small />
            ))}
            {given % 10 > 0 && <Units cells={looks(given % 10)} emoji={emoji} />}
          </span>
        )}
      </div>
      <div className={basketClass}>
        <span className="text-3xl" aria-hidden="true">🧺</span>
        {boxes(board.boxes)}
        {board.units > 0 && units(
          <span className="flex flex-wrap items-center justify-center gap-1.5">
            <OpenBoxes cells={looks(board.units)} emoji={emoji} big={unitMoves} />
          </span>,
        )}
      </div>
    </div>
  )
}

// ---------- L'explication d'une erreur ----------

export interface Lesson {
  steps: readonly Step[]
  index: number
  /** Le résultat de l'étape en cours est révélé. */
  solved: boolean
}

function FrameView({ shown, emoji }: { shown: Frame; emoji: string }) {
  const boxes = looks(shown.boxes, shown.dimBoxes, shown.goneBoxes)
  const units = looks(shown.units, shown.dimUnits, shown.goneUnits)
  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5">
      {boxes.map((look, i) => (
        <TenBox key={`${look}-${i}`} look={look} small />
      ))}
      <OpenBoxes cells={units} emoji={emoji} />
    </div>
  )
}

/** Les boîtes en haut, et dessous une égalité par étape. */
export function LessonCard({ lesson, emoji }: { lesson: Lesson; emoji: string }) {
  const current = lesson.steps[lesson.index]
  return (
    <div className="card flex w-full flex-col items-center gap-3 p-3">
      <FrameView shown={lesson.solved ? current.after : current.before} emoji={emoji} />
      <ol className="flex flex-col items-center gap-1" aria-live="polite">
        {lesson.steps.slice(0, lesson.index + 1).map((s, i) => {
          const active = i === lesson.index
          return (
            <li
              key={i}
              className={`text-2xl font-extrabold tabular-nums ${active ? 'text-ink' : 'text-ink-soft/70'}`}
            >
              {s.a} {s.op === 'add' ? '+' : '−'} {s.b} = {active && !lesson.solved ? '…' : s.total}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
