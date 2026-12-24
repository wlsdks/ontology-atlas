/** Text that may take two lines of its row and no more. */
export const TWO_LINES = 'min-w-0 line-clamp-2 break-words';

/** The small round number of a risk, in its own column. */
export function RiskNumber({ value }: { value: number }) {
  return (
    <span aria-hidden className="inline-flex size-4 flex-none items-center justify-center rounded-full border border-[color:var(--color-border-strong)] text-caption tabular-nums text-[color:var(--color-text-tertiary)]">
      {value}
    </span>
  );
}
