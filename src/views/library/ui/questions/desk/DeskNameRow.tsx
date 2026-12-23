/** One page or source by name, 32 px high, with one fact of it at the right. */
export function DeskNameRow({ name, meta, testId, onPress }: {
  name: string;
  meta: string;
  testId: string;
  onPress: () => void;
}) {
  return <li>
    <button type="button" onClick={onPress} data-testid={testId}
      className="-mx-2 flex h-8 w-[calc(100%+1rem)] min-w-0 items-center gap-4 rounded-chip px-2 text-left transition-colors hover:bg-[color:var(--color-overlay-2)] focus-visible:outline-2 focus-visible:outline-[color:var(--color-indigo-focus-ring)]">
      <span title={name} className="min-w-0 flex-1 truncate text-body leading-body text-[color:var(--color-text-secondary)]">{name}</span>
      <span className="flex-none text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{meta}</span>
    </button>
  </li>;
}
