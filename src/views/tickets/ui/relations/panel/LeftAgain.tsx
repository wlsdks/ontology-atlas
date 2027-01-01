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
import { useToast } from '@/shared/ui/toast/toast';

import { charactersOver, MOST_CHARACTERS } from '../../../model/asked-length';
import { PersonTab } from '../picture/PictureHead';
import { OPENED_HEAD, TERTIARY } from './marks';
import { PANEL_ROW, PanelHead } from './RelationsPanel';

const LINES_AT_FIRST = 11;
const MOST_TABS = 28;

/** What several tickets left, each under its label, with a tab for each of them. */
export function LeftAgainRows({ groups, isFirst, onChoose }: { groups: readonly LeftGroup[]; isFirst: boolean; onChoose: (about: string) => void }) {
  const t = useTranslations('tickets.again');
  return (
    <section>
      <PanelHead isFirst={isFirst} name={t('title')} />
      <p className={cn('mb-1.5 text-body leading-body', TERTIARY)}>{t('lede')}</p>
      <RowList label={t('title')} testId="tickets-left-again-groups">
        {groups.map(({ about, tickets }) => (
          <li key={about}>
            <button type="button" data-row data-relation={about} data-relation-group onClick={() => onChoose(about)} className={cn(PANEL_ROW, 'grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 rounded-card py-1.75 text-[color:var(--color-text-primary)]')}>
              <span className="break-keep">{about}</span>
              <span className="tabular-nums">{t('tickets', { count: tickets })}</span>
              <span aria-hidden className="col-span-2 flex gap-0.75">{Array.from({ length: Math.min(tickets, MOST_TABS) }, (_, at) => <PersonTab key={at} isPerson={false} />)}</span>
            </button>
          </li>
        ))}
      </RowList>
    </section>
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
      <h2 tabIndex={-1} data-opened-head className={cn(OPENED_HEAD, 'mb-2')}>{props.group.about}</h2>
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
    <div data-testid="tickets-left-again-ends">
      <h3 className={cn('mb-1.5 text-body leading-body', TERTIARY)}>{t('makes')}</h3>
      <Textarea aria-label={t('makes')} aria-describedby={over > 0 ? overId : undefined} autoGrow rows={2} maxRows={8} value={asked} onChange={(event) => setAsked(event.target.value)} />
      {over > 0 ? <p id={overId} role="alert" className="mt-2.5 text-body leading-body text-[color:var(--color-danger-text)]">{all('newTicket.over', { most: MOST_CHARACTERS, over })}</p> : null}
      <div className="mt-2.5 flex flex-wrap justify-end gap-2">
        <Button variant="ghost" busy={doing === 'settle'} busyLabel={all('removing')} disabled={doing === 'make'} onClick={() => void press('settle')}>{t('noneNeeded')}</Button>
        <Button busy={doing === 'make'} busyLabel={all('making')} disabled={doing === 'settle' || asked.trim() === '' || over > 0} onClick={() => void press('make')}>{all('make')}</Button>
      </div>
      <PanelHead name={t('ends')} beside={lines.length} />
      <ul>
        {(isWhole ? lines : lines.slice(0, LINES_AT_FIRST)).map(({ ticket, line, text }) => (
          <li key={`${ticket} ${line}`} className="grid grid-cols-[minmax(44px,max-content)_minmax(0,1fr)] gap-2 py-1.25 text-body leading-body">
            <TextPress className="text-left tabular-nums" onClick={() => onOpen(ticket)}>{ticket}</TextPress>
            <span className="break-keep [overflow-wrap:anywhere]"><AuthoredText text={text} codeClassName="font-mono text-code" /></span>
          </li>
        ))}
      </ul>
      {lines.length > LINES_AT_FIRST ? <TextPress aria-expanded={isWhole} className="mt-0.5" onClick={() => setWhole(!isWhole)}>{isWhole ? all('whyLess') : all('whyMore', { count: lines.length - LINES_AT_FIRST })}</TextPress> : null}
    </div>
  );
}
