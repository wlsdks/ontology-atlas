import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { RelationWords } from '@/shared/lib/tickets/relations/use-relation-words';
import type { OutsideScope } from '@/shared/lib/tickets/use-tickets-outside-scope';
import { textPressClass } from '@/shared/ui/controls/text-press';
import { Link } from '@/shared/ui/routing/link';

import { GroupHead, LIST_SAYS } from '../list/TicketList';
import { Fold } from './Fold';

const SAYS = cn(LIST_SAYS, 'pb-2.5');
const ANSWER = 'px-5.25 pt-1.5 text-body-lg leading-body-lg text-[color:var(--color-text-primary)]';
const MOST_SHOWN = 20;

export const fewSaid = (merged: number, t: ReturnType<typeof useTranslations<'tickets.relations'>>) => (merged > MOST_SHOWN ? t('fewOf', { n: merged }) : t('few', { n: merged }));

type Told = NonNullable<OutsideScope['last']>;

/** What the list at the left says before its lines: what the figures rest on, and what they leave out. */
export function OutsideHead({ last: { told, map, isMapUnread }, isStale, names }: { last: Told; isStale: boolean; names: RelationWords }) {
  const all = useTranslations('tickets');
  const t = useTranslations('tickets.relations');
  const linesTitle = useTranslations('topology.outside')('title');
  const { basis, standing, parts, fewestTickets } = told;
  const { merged, compared, withoutScope } = basis;
  const isFew = standing.kind === 'few';
  const isWithoutBasis = standing.kind === 'too-many-without-scope';
  const [nearest] = parts;
  return (
    <>
      <GroupHead name={isFew ? t('titleFew') : linesTitle} />
      {isStale ? <p role="status" className={SAYS}>{all('stale')}</p> : null}
      {isFew ? (
        <>
          <p className={SAYS}>{fewSaid(merged, t)}</p>
          <p className={SAYS}>{t('counts')}</p>
          {nearest && nearest.tickets > 0 ? <p className={SAYS}>{t('near', { a: names.inSentence(nearest.place), k: nearest.tickets, fewest: fewestTickets })}</p> : null}
        </>
      ) : isWithoutBasis ? null : (
        <>
          <p className={cn(LIST_SAYS, 'pb-1')}>{t('basis', { n: compared })}</p>
          <NotCompared basis={basis} />
        </>
      )}
      {told.isMapHistoryKnown ? null : <p className={SAYS}>{t('historyUnknown')}</p>}
      {told.isKept ? null : <p className={SAYS}>{t('notKept')}</p>}
      {isMapUnread ? <p className={SAYS}>{t('mapUnread')}</p> : map === null || told.map !== 'read' ? (
        <p className={cn(SAYS, 'flex flex-wrap gap-x-3')}>{t('noMap')} <Link to="/$locale/topology/" className={textPressClass({})}>{t('openMap')}</Link></p>
      ) : null}
      {standing.kind === 'no-line' ? <p className={cn(ANSWER, 'pb-3.25')}>{t('none')}</p> : null}
      {isWithoutBasis ? (
        <>
          <p className={cn(ANSWER, 'pb-1')}>{t('many', { k: withoutScope, n: merged })}</p>
          <p className={SAYS}>{t('manyWhy')}</p>
        </>
      ) : null}
    </>
  );
}

/** The tickets left out, by why, and what counts at all. */
function NotCompared({ basis: { withoutScope, needsMap, notReadable } }: { basis: Told['told']['basis'] }) {
  const t = useTranslations('tickets.relations');
  const [isOpen, setOpen] = useState(false);
  const reasons = Object.entries({ withoutScope, needsMap, notReadable } as const) as ['withoutScope' | 'needsMap' | 'notReadable', number][];
  const all = withoutScope + needsMap + notReadable;
  if (all === 0) return null;
  return (
    <div className="px-5.25 pb-2.5 text-body leading-body text-[color:var(--color-text-tertiary)]">
      <Fold label={t('notCompared', { n: all })} isOpen={isOpen} onToggle={() => setOpen(!isOpen)} className="font-normal text-[color:var(--color-text-tertiary)]">
        <div className="pl-4.5 pt-1.5">
          {reasons.map(([why, n]) => (n > 0 ? <p key={why}>{t(why, { n })}</p> : null))}
          <p>{t('counts')}</p>
        </div>
      </Fold>
    </div>
  );
}
