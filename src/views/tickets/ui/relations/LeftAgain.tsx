import { useId, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { LeftGroup } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { settleLines, writeTicket } from '@/shared/lib/tickets/ticket-acts';
import { Button, Textarea } from '@/shared/ui';
import { AuthoredText } from '@/shared/ui/authored-text/authored-text';
import { RowList } from '@/shared/ui/controls/row-list';
import { TextPress } from '@/shared/ui/controls/text-press';
import { LooseStub } from '@/shared/ui/paper-ticket/paper-ticket';
import { areaRowClass } from '@/shared/ui/surfaces/area';
import { useToast } from '@/shared/ui/toast/toast';
import { PAGE_TITLE } from '@/shared/ui/tokens/page-frame';

import { charactersOver, MOST_CHARACTERS } from '../../model/asked-length';
import { GroupHead, LIST_SAYS } from '../list/TicketList';

const LINES_AT_FIRST = 11;

/** What several tickets left, each under its label. */
export function LeftAgainRows({ groups, opened, onChoose }: { groups: readonly LeftGroup[]; opened: LeftGroup | undefined; onChoose: (about: string) => void }) {
  const t = useTranslations('tickets.again');
  return (
    <>
      <GroupHead name={t('title')} />
      <p className={cn(LIST_SAYS, 'pb-2.5')}>{t('lede')}</p>
      <RowList label={t('title')} testId="tickets-left-again-groups" className="gap-1 pl-2">
        {groups.map((group) => {
          const isOpened = group === opened;
          return (
            <li key={group.about}>
              <button
                type="button"
                data-row
                data-relation={group.about}
                data-relation-group
                data-opened={isOpened || undefined}
                aria-current={isOpened ? 'true' : undefined}
                onClick={() => onChoose(group.about)}
                className={cn(
                  areaRowClass(isOpened),
                  'grid min-h-16 grid-cols-[3.5rem_minmax(0,1fr)] content-start gap-y-1.5 px-3.25 py-2.75 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
                  isOpened ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-overlay-1)] active:bg-[color:var(--color-overlay-2)]',
                )}
              >
                <span className="text-title leading-title font-[var(--font-weight-emphasis)] tabular-nums">{t('tickets', { count: group.tickets })}</span>
                <span title={group.about} className={cn('truncate text-body-lg leading-title', isOpened && 'font-[var(--font-weight-emphasis)]')}>{group.about}</span>
                <span aria-hidden className="ticket-marks col-start-2">{Array.from({ length: group.tickets }, (_, at) => <i key={at} />)}</span>
              </button>
            </li>
          );
        })}
      </RowList>
    </>
  );
}

interface LeftAgainProps {
  group: LeftGroup;
  root: string;
  onOpen: (number: string) => void;
  onMade: (number: string) => void;
  /** The group is about to go, and this with it. */
  onSettle: () => void;
}

/** One label with every line left under it, and the one ticket that would end them. */
export function LeftAgain(props: LeftAgainProps) {
  return (
    <>
      <h2 className={cn(PAGE_TITLE, 'mb-5 break-words pr-10 font-[var(--font-weight-strong)]')}>{props.group.about}</h2>
      <Ends {...props} />
    </>
  );
}

function Ends({ group: { about, lines, tickets }, root, onOpen, onMade, onSettle }: LeftAgainProps) {
  const t = useTranslations('tickets.again');
  const all = useTranslations('tickets');
  const toast = useToast();
  const proposed = t('asked', { about, count: tickets });
  const [asked, setAsked] = useArrivalMemory(`tickets:again:${root}:${about}`, proposed, (value) => value !== proposed && value.trim() !== '');
  const [isWhole, setWhole] = useState(false);
  const [doing, setDoing] = useState<'make' | 'settle' | null>(null);
  const overId = useId();
  const over = charactersOver(asked);
  const at = lines.map(({ ticket, line }) => ({ ticket, line }));
  const sayStanding = (standing: number | null) => toast.show(standing === null ? all('leftFailed') : all('leftPartly', { count: standing }), 'error');
  // Stays so once they are settled: this group is drawn a moment longer, and a second press would find nothing to settle.
  const isPressed = useRef(false);
  const undo = async () => {
    const standing = await settleLines(root, at, 'undo');
    isPressed.current = false;
    if (standing !== 0) sayStanding(standing);
  };
  const press = async (act: 'make' | 'settle') => {
    if (isPressed.current) return;
    isPressed.current = true;
    setDoing(act);
    if (act === 'make') {
      const made = await writeTicket(root, asked.trim(), { from: at });
      if (made?.notSettled.length !== 0) sayStanding(made && made.notSettled.length);
      if (made) onMade(made.number);
      isPressed.current = made !== null;
    } else {
      onSettle();
      const standing = await settleLines(root, at, 'not-needed');
      if (standing === 0) toast.show(t('settled', { count: lines.length }), 'info', { label: all('undo'), onClick: () => void undo(), undoes: true });
      else sayStanding(standing);
      isPressed.current = standing === 0;
    }
    setDoing(null);
  };
  return (
    <LooseStub testId="tickets-left-again-ends">
      <div className="pb-5.5 pl-6 pr-7 pt-4.5">
        <h3 className="mb-2.5 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)]">{t('makes')}</h3>
        <Textarea aria-label={t('makes')} aria-describedby={over > 0 ? overId : undefined} autoGrow rows={2} maxRows={8} value={asked} onChange={(event) => setAsked(event.target.value)} />
        {over > 0 ? <p id={overId} role="alert" className="mt-2.5 text-body leading-body text-[color:var(--color-danger-text)]">{all('newTicket.over', { most: MOST_CHARACTERS, over })}</p> : null}
        <h4 className="mt-4.5 flex h-7 items-center text-body leading-body text-[color:var(--color-text-tertiary)]">{t('ends')}<span className="ml-1.5 tabular-nums text-[color:var(--color-text-secondary)]">{lines.length}</span></h4>
        <ul>
          {(isWhole ? lines : lines.slice(0, LINES_AT_FIRST)).map(({ ticket, line, text }) => (
            <li key={`${ticket} ${line}`} className="flex gap-4 border-t border-[color:var(--color-border-soft)] py-2 text-body-lg leading-body-lg">
              <TextPress className="w-11 text-left text-body tabular-nums" onClick={() => onOpen(ticket)}>{ticket}</TextPress>
              <span className="min-w-0 break-words"><AuthoredText text={text} codeClassName="font-mono text-body" /></span>
            </li>
          ))}
        </ul>
        {lines.length > LINES_AT_FIRST ? (
          <div className="border-t border-[color:var(--color-border-soft)] py-2.25"><TextPress aria-expanded={isWhole} onClick={() => setWhole(!isWhole)}>{isWhole ? all('whyLess') : all('whyMore', { count: lines.length - LINES_AT_FIRST })}</TextPress></div>
        ) : null}
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="ghost" busy={doing === 'settle'} busyLabel={all('removing')} disabled={doing === 'make'} onClick={() => void press('settle')}>{t('noneNeeded')}</Button>
          <Button busy={doing === 'make'} busyLabel={all('making')} disabled={doing === 'settle' || asked.trim() === '' || over > 0} onClick={() => void press('make')}>{all('make')}</Button>
        </div>
      </div>
    </LooseStub>
  );
}
