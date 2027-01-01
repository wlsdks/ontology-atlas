import { useRef, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { RowRead } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { useRowGlide } from '@/shared/lib/list-rows/use-row-glide';
import { RowList } from '@/shared/ui/controls/row-list';

import { numberOfRead, readsOf, type TicketGroup } from '../../model/ticket-groups';
import type { TicketWords } from '../use-ticket-words';
import { TicketRow } from './TicketRow';

export const LIST_SAYS = 'px-5.25 text-body leading-body text-[color:var(--color-text-tertiary)]';

interface TicketListProps {
  groups: readonly TicketGroup[];
  opened: string | null;
  questionOf: (read: RowRead) => string | null;
  words: TicketWords;
  onOpen: (number: string) => void;
}

/** The list as it goes on by itself: what moves in it is seen to move. `after` stands under its last row. */
export function LiveTicketList({ after, ...props }: TicketListProps & { after: ReactNode }) {
  const list = useRef<HTMLDivElement>(null);
  useRowGlide(list, props.groups.map((group) => `${groupKey(group)}: ${readsOf(group).map(numberOfRead).join(' ')}`).join(', '));
  return (
    <div ref={list}>
      <TicketList {...props} />
      {after ? <div data-glide="after" className={cn(LIST_SAYS, 'pt-4')}>{after}</div> : null}
    </div>
  );
}

const groupKey = (group: TicketGroup) => ('day' in group ? `${group.kind} ${group.day}` : group.kind);

/** Every ticket under what became of it. The arrow keys walk the rows of all groups, inside what holds `ONE_WALK`. */
export function TicketList({ groups, opened, questionOf, words, onOpen }: TicketListProps) {
  const format = useFormatter();
  return groups.map((group) => {
    const key = groupKey(group);
    const name = words.group(group);
    const reads = readsOf(group);
    const isWhole = group.kind === 'open';
    return (
      <section key={key} data-ticket-group={group.kind}>
        <GroupHead glide={key} name={name}>{format.number(reads.length)}</GroupHead>
        <RowList label={name} className={cn(isWhole && 'gap-1.5')}>
          {reads.map((read) => (
            <li key={numberOfRead(read)} data-glide={numberOfRead(read)} data-glide-group={group.kind} className="min-w-0">
              <TicketRow read={read} isOpened={numberOfRead(read) === opened} question={questionOf(read)} words={words} onOpen={onOpen} />
            </li>
          ))}
        </RowList>
      </section>
    );
  });
}

export function GroupHead({ glide, name, children }: { glide?: string; name: string; children?: ReactNode }) {
  return (
    <h2 data-glide={glide} className="flex items-baseline gap-2 px-5.25 pb-2 pt-4 text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]">
      {name}
      <span className="font-normal tabular-nums text-[color:var(--color-text-quaternary)]">{children}</span>
    </h2>
  );
}

/** What is no ticket, at the list's foot: how much there is of it, and the press that opens it. */
export function ListFoot({ rows }: { rows: readonly { testId: string; name: string; count: number; isOpened: boolean; onOpen: () => void }[] }) {
  const t = useTranslations('tickets');
  const format = useFormatter();
  return (
    <RowList label={t('title')} className="flex-none border-t border-[color:var(--color-divider)] pb-2.5 pt-2">
      {rows.map(({ testId, name, count, isOpened, onOpen }) => (
        <li key={testId}>
          <button
            type="button"
            data-row
            data-testid={testId}
            aria-current={isOpened ? 'true' : undefined}
            onClick={onOpen}
            className={cn(
              'ml-2 flex h-9 w-[calc(100%-1.125rem)] items-center justify-between rounded-card px-3.25 text-left text-body leading-body outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
              isOpened ? 'bg-[color:var(--color-raised)] font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-overlay-1)] active:bg-[color:var(--color-overlay-2)]',
            )}
          >
            {name}
            <span className="font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{format.number(count)}</span>
          </button>
        </li>
      ))}
    </RowList>
  );
}
