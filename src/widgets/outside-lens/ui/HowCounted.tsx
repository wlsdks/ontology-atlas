import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { OutsideScopeTold } from '@/shared/lib/tickets/use-tickets-outside-scope';
import { Disclosure } from '@/shared/ui/controls/disclosure';
import { MAP_PANEL_MORE } from '@/shared/ui/surfaces/map-list-panel';

import { SECONDARY, TERTIARY } from './tones';

const LEFT_OUT = ['withoutScope', 'needsMap', 'notReadable'] as const;
const JOINS_WITHOUT_SPACE: ReadonlySet<string> = new Set(['ja', 'zh']);

/** What counts, in what order, and which tickets are left out. */
export function HowCounted({ told: { basis, isKept, isMapHistoryKnown } }: { told: OutsideScopeTold }) {
  const t = useTranslations('topology.outside');
  const words = useTranslations('tickets.relations');
  const locale = useLocale();
  const all = LEFT_OUT.reduce((sum, why) => sum + basis[why], 0);
  return (
    <Disclosure summary={t('howTitle')} summaryTestId="outside-lens-how" summaryClassName={cn(MAP_PANEL_MORE, SECONDARY)}>
      <div className={cn('mt-1 max-h-40 overflow-y-auto text-label', TERTIARY)}>
        <p>{[words('counts'), t('order')].join(JOINS_WITHOUT_SPACE.has(locale) ? '' : ' ')}</p>
        {isMapHistoryKnown ? null : <p>{words('historyUnknown')}</p>}
        {all > 0 ? <p>{words('notCompared', { n: all })}</p> : null}
        {LEFT_OUT.map((why) => (basis[why] > 0 ? <p key={why}>{words(why, { n: basis[why] })}</p> : null))}
        {isKept ? null : <p>{words('notKept')}</p>}
      </div>
    </Disclosure>
  );
}
