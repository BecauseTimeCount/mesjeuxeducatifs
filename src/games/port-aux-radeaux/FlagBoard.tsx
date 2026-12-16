import { countFlags, FLAG_CELLS, flagKey, MAX_FACTOR, tierOfFact } from './logic'
import type { TableTier } from './logic'
import { PENNANT_SHAPE } from './RaftScene'

// ============================================================
// Le tableau des fanions : la table de multiplication, qui se
// remplit à mesure que l'enfant réussit un calcul du premier coup.
// ============================================================

/** Une couleur par famille de tables ; le nombre reste écrit dessus. */
const COLORS: Readonly<Record<TableTier, string>> = {
  1: 'var(--color-sun)',
  2: 'var(--color-leaf)',
  3: 'var(--color-sky)',
}

const FACTORS = Array.from({ length: MAX_FACTOR }, (_, i) => i + 1)

export function FlagBoard({ flags, fresh }: { flags: readonly string[]; fresh: readonly string[] }) {
  return (
    <div
      className="card grid w-full max-w-lg grid-cols-11 gap-[3px] p-2 sm:p-3"
      role="img"
      aria-label={`${countFlags(flags)} fanions hissés sur ${FLAG_CELLS}`}
    >
      {[0, ...FACTORS].flatMap((rows) =>
        [0, ...FACTORS].map((seats) => {
          const id = `${rows}-${seats}`
          if (rows === 0 || seats === 0) {
            return (
              <span
                key={id}
                className="grid aspect-square place-items-center text-sm font-extrabold text-ink-soft sm:text-base"
              >
                {rows === 0 && seats === 0 ? '×' : rows + seats}
              </span>
            )
          }
          const key = flagKey({ rows, seats })
          if (!flags.includes(key)) {
            return <span key={id} className="aspect-square rounded-md bg-sand/60" />
          }
          return (
            <span key={id} className="grid aspect-square items-center rounded-md bg-lagoon-50">
              <span
                className={`grid h-3/4 items-center pl-[2px] text-[11px] leading-none font-extrabold text-ink sm:text-sm ${
                  fresh.includes(key) ? 'animate-pop' : ''
                }`}
                style={{ background: COLORS[tierOfFact({ rows, seats })], clipPath: PENNANT_SHAPE }}
              >
                {rows * seats}
              </span>
            </span>
          )
        }),
      )}
    </div>
  )
}
