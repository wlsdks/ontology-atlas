import { useLocale } from 'use-intl';

import type { LineSum } from '../../model/work/changed-parts';

const LONG = 10_000;

/** Lines added and removed as written everywhere on Work: empty for none, and in thousands from ten thousand. */
export function useLineFigures(): (sum: LineSum) => { added: string; removed: string } {
  const locale = useLocale();
  const figure = (count: number) => (count >= LONG ? `${Math.floor(count / 1000).toLocaleString(locale)}k` : count.toLocaleString(locale));
  return ({ added, removed }) => ({ added: added > 0 ? `+${figure(added)}` : '', removed: removed > 0 ? `−${figure(removed)}` : '' });
}

export const ADDED_CLASS = 'text-[color:var(--terminal-green)]';
export const REMOVED_CLASS = 'text-[color:var(--terminal-red)]';

/** Both figures beside one another, for a line with no columns. */
export function Lines({ sum }: { sum: LineSum }) {
  const { added, removed } = useLineFigures()(sum);
  return (
    <span data-testid="work-lines" className="flex flex-none gap-1.75 text-label leading-label tabular-nums">
      {added ? <span className={ADDED_CLASS}>{added}</span> : null}
      {removed ? <span className={REMOVED_CLASS}>{removed}</span> : null}
    </span>
  );
}
