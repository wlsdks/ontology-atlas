import { ADDED_CLASS, REMOVED_CLASS } from '@/widgets/work-monitor';

import { useLineFigures } from '../Lines';

/** Lines added and removed, in a row of a conversation. */
export function Figures({ lines }: { lines: { added: number; removed: number } }) {
  const { added, removed } = useLineFigures()(lines);
  return (
    <span className="flex flex-none gap-2 tabular-nums">
      {added ? <span className={ADDED_CLASS}>{added}</span> : null}
      {removed ? <span className={REMOVED_CLASS}>{removed}</span> : null}
    </span>
  );
}
