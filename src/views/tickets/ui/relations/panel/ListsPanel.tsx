import { useTranslations } from 'use-intl';

import type { KeepsBeingLeft, LeftForPerson } from '@/shared/contract/tickets';
import { linesOf } from '@/shared/lib/tickets/relations/listed-lines';
import type { RelationWords } from '@/shared/lib/tickets/relations/use-relation-words';
import type { OutsideScope } from '@/shared/lib/tickets/use-tickets-outside-scope';

import { LeftAgainRows } from './LeftAgain';
import { LineRows } from './LineRows';
import { NoScopes } from './NoScopes';
import { PersonRows } from './PersonRows';
import { OnePaper } from './RelationsPanel';
import { WhatCounted } from './WhatCounted';

interface ListsPanelProps {
  forPerson: LeftForPerson | null;
  keeps: KeepsBeingLeft;
  outside: OutsideScope;
  names: RelationWords;
  lastLine: string | null;
  onTicket: (number: string) => void;
  onPoint: (number: string | null) => void;
  onGroup: (about: string) => void;
  onLine: (key: string) => void;
}

/** What the tickets have in common: what they left for a person, what several left, and the scopes they often went beyond. */
export function ListsPanel({ forPerson, keeps: { groups }, outside, names, lastLine, onTicket, onPoint, onGroup, onLine }: ListsPanelProps) {
  const linesTitle = useTranslations('topology.outside')('title');
  const { last, isStale } = outside;
  const lines = linesOf(last?.told ?? null);
  const hasLines = lines.numbered.length + lines.settling.length + lines.weaker.length + lines.calmer.length > 0;
  const hasPerson = forPerson !== null && forPerson.lines.length > 0;
  return (
    <OnePaper>
      <div data-relations-lists>
      {hasPerson ? <PersonRows left={forPerson} onTicket={onTicket} onPoint={onPoint} /> : null}
      {groups.length > 0 ? <LeftAgainRows groups={groups} isFirst={!hasPerson} onChoose={onGroup} /> : null}
      {last && hasLines ? (
        <section>
          <LineRows lines={lines} label={linesTitle} isFirst={!hasPerson && groups.length === 0} names={names} last={lastLine} onPress={onLine} />
          <WhatCounted last={last} isStale={isStale} />
        </section>
      ) : hasPerson || groups.length > 0 ? null : <NoScopes title={linesTitle} outside={outside} names={names} />}
      </div>
    </OnePaper>
  );
}
