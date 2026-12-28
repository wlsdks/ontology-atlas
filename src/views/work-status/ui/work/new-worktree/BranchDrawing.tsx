const QUIET = 'var(--color-text-quaternary)';

/** Left of a tile's two lines: a ring level with the branch, a dot level with what it starts from. */
export function BranchDrawing({ isNew, isChosen, isQuiet = false }: { isNew: boolean; isChosen: boolean; /** While another branch is being looked for. */ isQuiet?: boolean }) {
  const ink = isQuiet ? QUIET : isChosen ? 'var(--color-indigo-brand)' : 'var(--color-text-tertiary)';
  return (
    <svg aria-hidden width={isNew ? 34 : 16} height={64} fill="none" className="block flex-none">
      {isNew ? (
        <>
          <path d="M8 64V0" stroke={QUIET} strokeWidth={1.5} />
          <path d="M8 50C8 36 26 37 26 20.5" stroke={ink} strokeWidth={1.5} />
          <circle cx={8} cy={50} r={4} fill={QUIET} />
          <circle cx={26} cy={16} r={4.5} stroke={ink} strokeWidth={1.75} />
        </>
      ) : (
        <>
          <path d="M8 64V20.5" stroke={ink} strokeWidth={1.5} />
          <circle cx={8} cy={50} r={4} fill={ink} />
          <circle cx={8} cy={16} r={4.5} stroke={ink} strokeWidth={1.75} />
        </>
      )}
    </svg>
  );
}
