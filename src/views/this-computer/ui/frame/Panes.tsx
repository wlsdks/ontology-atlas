import type { ReactNode, Ref } from 'react';

import { Area } from '@/shared/ui/surfaces/area';

interface PanesProps {
  list: ReactNode;
  listLabel: string;
  /** The scroller of the list, for what must know its height. */
  listRef?: Ref<HTMLDivElement>;
  /** `AreaHead` and `AreaBody`. */
  area: ReactNode;
  areaLabel: string;
}

/** The list and what it opens, each scrolling on its own; on a narrow page the area lies under the list and both scroll as one. */
export function Panes({ list, listLabel, listRef, area, areaLabel }: PanesProps) {
  return (
    <div className="scrollbar-subtle grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_clamp(360px,calc(41.7cqw-135px),760px)] gap-(--area-gap) tabular-nums @max-fold/page:block @max-fold/page:overflow-y-auto">
      <section ref={listRef} aria-label={listLabel} data-testid="computer-list" className="scrollbar-subtle @container/list relative my-(--area-inset) ml-(--area-gap) min-h-0 overflow-y-auto rounded-panel @max-fold/page:mr-(--area-gap) @max-fold/page:overflow-visible">
        <div className="flex min-h-full flex-col">{list}</div>
      </section>
      <Area as="aside" left="fold" right="sheet" ground="computer" aria-label={areaLabel} data-testid="computer-area" className="@max-fold/page:mt-0">
        {area}
      </Area>
    </div>
  );
}
