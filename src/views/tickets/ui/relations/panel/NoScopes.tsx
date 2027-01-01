import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { RelationWords } from '@/shared/lib/tickets/relations/use-relation-words';
import type { OutsideScope, OutsideScopeTold } from '@/shared/lib/tickets/use-tickets-outside-scope';
import { WaitStage } from '@/shared/ui';
import { TextPress } from '@/shared/ui/controls/text-press';

import { TERTIARY } from './marks';
import { PanelHead } from './RelationsPanel';

/** The panel when it has no list at all: why there is no scope to show. */
export function NoScopes({ title, outside: { last, unread, askAgain }, names }: { title: string; outside: OutsideScope; names: RelationWords }) {
  const all = useTranslations('tickets');
  return (
    <section data-testid="tickets-no-scopes">
      <PanelHead isFirst name={title} />
      {last ? <WhyNone told={last.told} names={names} />
      : unread ? <p role="status" className={cn('text-body leading-body', TERTIARY)}>{all(`unread.${unread}`)} <TextPress onClick={askAgain}>{all('unread.again')}</TextPress></p>
      : <div className="relative h-40"><WaitStage mark="reading" delayed title={all('reading')} /></div>}
    </section>
  );
}

function WhyNone({ told: { standing, basis: { merged, withoutScope, openTickets, lastMergedAt } }, names }: { told: OutsideScopeTold; names: RelationWords }) {
  const t = useTranslations('tickets.relations');
  const scopes = useTranslations('topology.outside');
  const says: Record<typeof standing.kind, (string | null)[]> = {
    few: [scopes('fewMerged', { n: merged })],
    'too-many-without-scope': [t('many', { k: withoutScope, n: merged }), t('manyWhy')],
    'none-merged': [t('noneMerged'), openTickets > 0 ? t('open', { n: openTickets }) : null],
    'none-lately': [t('noneLately'), lastMergedAt ? t('last', { day: names.dayAndYear(lastMergedAt) }) : null],
    'no-line': [t('none')],
    lines: [t('none')],
  };
  return says[standing.kind].map((each) => (each === null ? null : <p key={each} className={cn('break-keep text-body leading-body', TERTIARY)}>{each}</p>));
}
