import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { RelationWords } from '@/shared/lib/tickets/relations/use-relation-words';
import type { OutsideScopeTold } from '@/shared/lib/tickets/use-tickets-outside-scope';
import { MapPanelZone } from '@/shared/ui/surfaces/map-list-panel';

import type { LensStand } from '../model/lens-stand';
import { PRESS, SeeTickets } from './SeeTickets';
import { PRIMARY, SECONDARY } from './tones';

interface NoLinesProps {
  stand: Exclude<LensStand, { kind: 'lines' }>;
  names: RelationWords;
  onAgain: () => void;
  onAllow: () => void;
}

/** What stands in the list's place while there is no line to list. */
export function NoLines({ stand, names, onAgain, onAllow }: NoLinesProps) {
  const t = useTranslations('topology.outside');
  const tickets = useTranslations('tickets');
  const again = <button type="button" data-testid="outside-lens-again" onClick={onAgain} className={PRESS}>{tickets('unread.again')}</button>;
  switch (stand.kind) {
    case 'reading': {
      const { read, of } = stand.progress ?? { read: 0, of: 0 };
      const isOfGit = of > 0 && read === of;
      return <Says lead={isOfGit ? tickets('relations.readingGit') : tickets('reading')} line={of > 0 && !isOfGit ? tickets('relations.line', { k: read, n: of }) : null} />;
    }
    case 'map-unread': return <Says lead={t('mapUnread')} press={again} />;
    case 'folder-gone': return <Says lead={tickets('unread.title')} line={tickets('unread.folder-gone', { project: stand.project })} />;
    case 'unread': {
      const { why } = stand;
      const allow = <button type="button" data-testid="outside-lens-allow" onClick={onAllow} className={PRESS}>{tickets('unread.choose')}</button>;
      return <Says lead={tickets(why === 'no-repository' ? 'unread.noPlace' : 'unread.title')} line={tickets(`unread.${why}`)} press={why === 'not-granted' ? allow : why === 'unreadable' ? again : null} />;
    }
    case 'told': return <Told told={stand.told} names={names} />;
  }
}

function Told({ told: { standing, basis, parts, fewestTickets }, names }: { told: OutsideScopeTold; names: RelationWords }) {
  const t = useTranslations('topology.outside');
  const words = useTranslations('tickets.relations');
  const { merged, withoutScope, openTickets, lastMergedAt } = basis;
  const nearest = parts.find(({ tickets }) => tickets > 0);
  switch (standing.kind) {
    case 'few': return <Says lead={t('fewMerged', { n: merged })} line={nearest ? t('nearOnMap', { a: names.inSentence(nearest.place), k: nearest.tickets, fewest: fewestTickets }) : null} press={<SeeTickets />} />;
    case 'too-many-without-scope': return <Says lead={words('many', { k: withoutScope, n: merged })} line={words('manyWhy')} />;
    case 'none-merged': return <Says lead={words('noneMerged')} line={openTickets > 0 ? words('open', { n: openTickets }) : null} />;
    case 'none-lately': return <Says lead={words('noneLately')} line={lastMergedAt ? words('last', { day: names.dayAndYear(lastMergedAt) }) : null} />;
    case 'no-line':
    case 'lines': return <Says lead={words('none')} />;
  }
}

function Says({ lead, line = null, press = null }: { lead: string; line?: string | null; press?: ReactNode }) {
  return (
    <MapPanelZone data-testid="outside-lens-says">
      <p className={cn('text-pretty text-body', PRIMARY)}>{lead}</p>
      {line === null ? null : <p className={cn('text-pretty text-label tabular-nums', SECONDARY)}>{line}</p>}
      {press}
    </MapPanelZone>
  );
}
