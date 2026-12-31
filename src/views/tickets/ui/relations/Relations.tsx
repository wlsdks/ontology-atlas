import { useEffect, useRef } from 'react';
import { useTranslations } from 'use-intl';

import type { KeepsBeingLeft, LeftGroup } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { usePageFolds } from '@/shared/lib/navigation/use-page-folds';
import { scrollEdgeMask, useScrollEdges } from '@/shared/lib/overlays/use-scroll-edges';
import { Area } from '@/shared/ui/surfaces/area';
import { PAGE_STAGE_FILL } from '@/shared/ui/tokens/page-frame';

import { LeftAgain, LeftAgainRows } from './LeftAgain';

const PANEL = { role: 'tabpanel', id: 'tickets-tabpanel-relations', 'aria-labelledby': 'tickets-tab-relations' } as const;
const TAB = '#tickets-tab-relations';

export const OPENED_GROUP_ROW = '[data-testid="tickets-left-again-groups"] [aria-current="true"]';

interface RelationsProps {
  keeps: KeepsBeingLeft;
  opened: LeftGroup | undefined;
  root: string;
  onChoose: (about: string) => void;
  onOpen: (number: string) => void;
  onMade: (number: string) => void;
}

/** What the tickets have in common: one list at the left, and beside it the one thing opened from it. */
export function Relations({ keeps, opened, root, onChoose, onOpen, onMade }: RelationsProps) {
  const t = useTranslations('tickets.again');
  const list = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(list);
  const isStacked = usePageFolds('fold');
  const about = opened?.about;
  const isBroughtIntoView = useRef(false);
  const settling = useRef<string | null>(null);

  useEffect(() => {
    if (area.current) area.current.scrollTop = 0;
    if (isBroughtIntoView.current) area.current?.scrollIntoView({ block: 'start' });
    isBroughtIntoView.current = false;
    if (settling.current === null || settling.current === about) return;
    settling.current = null;
    // The press that settled the group went away with it; a focus the person moved since stays.
    const { activeElement } = document;
    if (activeElement === null || activeElement === document.body) document.querySelector<HTMLElement>(about === undefined ? TAB : OPENED_GROUP_ROW)?.focus();
  }, [about]);

  const choose = (next: string) => {
    settling.current = null;
    if (isStacked && next === about) area.current?.scrollIntoView({ block: 'start' });
    else isBroughtIntoView.current = isStacked;
    onChoose(next);
  };

  if (!opened) {
    return (
      <div {...PANEL} className={cn(PAGE_STAGE_FILL, 'px-6')}>
        <p data-testid="tickets-relations-none" className="my-auto text-center text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{t('none')}</p>
      </div>
    );
  }
  return (
    <div {...PANEL} data-testid="tickets-relations" className="flex min-h-0 flex-1 @max-fold/page:flex-col @max-fold/page:overflow-y-auto">
      <div ref={list} style={isStacked ? undefined : scrollEdgeMask(edges)} className="flex w-90 min-w-0 flex-none flex-col overflow-y-auto overscroll-contain pb-5 pt-1 [scrollbar-width:none] @max-fold/page:w-full @max-fold/page:overflow-visible @wide/page:w-100 @min-[1540px]/page:w-110 @min-[1840px]/page:w-120">
        <LeftAgainRows groups={keeps.groups} opened={opened} onChoose={choose} />
      </div>
      <Area ref={area} left="fold" right="sheet" data-testid="tickets-relations-page" className="atlas-scroll-quiet flex-1 overflow-y-auto @max-fold/page:flex-none @max-fold/page:overflow-visible">
        <div className="px-6 pb-10 pt-5 @wide/page:px-10 @wide/page:pt-5.5">
          <div className="mx-auto w-full @min-[1540px]/page:max-w-[960px]">
            <LeftAgain key={opened.about} group={opened} root={root} onOpen={onOpen} onMade={onMade} onSettle={() => { settling.current = opened.about; }} />
          </div>
        </div>
      </Area>
    </div>
  );
}
