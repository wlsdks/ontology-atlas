const QUIET_LINE = 'stroke-[color:var(--color-text-quaternary)]';
const QUIET_DOT = 'fill-[color:var(--color-text-quaternary)]';
const LINE = 'stroke-[color:var(--color-text-tertiary)]';
const DOT = 'fill-[color:var(--color-text-tertiary)]';
const CHOSEN_LINE = 'stroke-[color:var(--color-indigo-brand)]';
const CHOSEN_DOT = 'fill-[color:var(--color-indigo-brand)]';

/** Left of a tile's two lines: a ring level with the branch, a dot level with what it starts from. */
export function BranchDrawing({ isNew, isChosen, isQuiet = false }: { isNew: boolean; isChosen: boolean; /** While another branch is being looked for. */ isQuiet?: boolean }) {
  const line = isQuiet ? QUIET_LINE : isChosen ? CHOSEN_LINE : LINE;
  const dot = isQuiet ? QUIET_DOT : isChosen ? CHOSEN_DOT : DOT;
  return (
    <svg aria-hidden width={isNew ? 34 : 16} height={64} fill="none" className="block flex-none">
      {isNew ? (
        <>
          <path d="M8 64V0" className={QUIET_LINE} strokeWidth={1.5} />
          <path d="M8 50C8 36 26 37 26 20.5" className={line} strokeWidth={1.5} />
          <circle cx={8} cy={50} r={4} className={QUIET_DOT} />
          <circle cx={26} cy={16} r={4.5} className={line} strokeWidth={1.75} />
        </>
      ) : (
        <>
          <path d="M8 64V20.5" className={line} strokeWidth={1.5} />
          <circle cx={8} cy={50} r={4} className={dot} />
          <circle cx={8} cy={16} r={4.5} className={line} strokeWidth={1.75} />
        </>
      )}
    </svg>
  );
}
