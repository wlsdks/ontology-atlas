import { useId, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { AskedMap, LineWork as LineWorkTold, WhyNoTicket } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { writeTicketForLine } from '@/shared/lib/tickets/ticket-acts';
import { Button, Textarea } from '@/shared/ui';
import { TextPress } from '@/shared/ui/controls/text-press';
import { LooseStub } from '@/shared/ui/paper-ticket/paper-ticket';

import { charactersOver, MOST_CHARACTERS } from '../../../model/asked-length';
import { actsOn, NAMED_BEHIND, type LineAct } from '../../../model/relations/line-acts';
import type { ListedLine } from '@/shared/lib/tickets/relations/listed-lines';
import { standingOf } from '@/shared/lib/tickets/ticket-standing';
import { Standing } from '../../Standing';
import { SECONDARY, TERTIARY } from './marks';
import type { RelationWords } from '@/shared/lib/tickets/relations/use-relation-words';

interface LineWorkProps {
  line: ListedLine;
  root: string;
  /** The map the line was told by. */
  map: AskedMap | null;
  /** That map could be read. */
  hasMap: boolean;
  names: RelationWords;
  onOpen: (number: string) => void;
  /** Something was written, or may have been: the lines are to be read again. */
  onWritten: () => void;
}

/** What came of an opened line, and what can be done about it: one ticket at a time, written at a press. */
export function LineWork(props: LineWorkProps) {
  const { line, root, hasMap, onOpen, onWritten } = props;
  const { work } = line;
  const t = useTranslations('tickets.relations');
  const focus = useFocusIntent();
  const [act, setAct] = useArrivalMemory<LineAct | null>(`tickets:line-act:${root}:${line.key}`, null);
  /** Written here, and not told of the line yet. */
  const [written, setWritten] = useState<string | null>(null);
  if (written !== null && work.kind === 'on-it') setWritten(null);
  const number = work.kind === 'on-it' ? work.row.number : written;
  const mayWrite = number === null && (work.kind === 'none' || (work.kind === 'since' && work.barred === null));
  const barred = whyBarred(work);
  const acts = mayWrite ? actsOn(line, hasMap) : [];
  // Words typed before another ticket came stay in sight until the person puts them away.
  const chosen = act !== null && (!mayWrite || acts.includes(act)) ? act : null;
  return (
    <>
      {number === null ? null : (
        <p className="mt-3 flex min-h-9 flex-wrap items-center gap-x-2 text-body-lg leading-body-lg">
          <span className={cn('text-body', TERTIARY)}>{t('itsTicket')}</span>
          <TextPress ref={focus.target('ticket')} data-testid="tickets-line-ticket" className="gap-2 text-body-lg leading-body-lg tabular-nums" onClick={() => onOpen(number)}>
            {number} <Standing standing={work.kind === 'on-it' ? standingOf(work.row) : 'not-begun'} />
          </TextPress>
        </p>
      )}
      {work.kind === 'since' ? <Since {...props} ticket={work.ticket} /> : null}
      {barred && !chosen ? <p className={cn('mt-2 text-body leading-body', TERTIARY)} data-testid="tickets-line-barred">{t(`barred.${barred}`)}</p> : null}
      {acts.length > 0 ? (
        <div className="mt-3 flex min-h-9 flex-wrap items-center gap-2" data-testid="tickets-line-acts">
          <span className={cn('text-body', TERTIARY)}>{t('asTicket')}</span>
          {acts.map((each) => (
            <ActButton key={each} act={each} isChosen={each === chosen} buttonRef={focus.target(each)} onPress={() => setAct(each === chosen ? null : each)} />
          ))}
        </div>
      ) : null}
      {chosen ? (
        <Draft
          key={chosen}
          {...props}
          act={chosen}
          mayWrite={mayWrite}
          onCancel={() => {
            setAct(null);
            focus.focus(mayWrite ? chosen : 'ticket');
          }}
          onMade={(made) => {
            setAct(null);
            setWritten(made);
            focus.focus('ticket');
            onWritten();
          }}
        />
      ) : null}
    </>
  );
}

/** Why nothing can be done about a line; one that went calmer needs no reason. */
function whyBarred(work: LineWorkTold): Exclude<WhyNoTicket, 'calmer'> | null {
  const why = work.kind === 'barred' ? work.why : work.kind === 'since' ? work.barred : null;
  return why === 'calmer' ? null : why;
}

function ActButton({ act, isChosen, buttonRef, onPress }: { act: LineAct; isChosen: boolean; buttonRef: (element: HTMLElement | null) => void; onPress: () => void }) {
  const t = useTranslations('tickets.relations');
  return <Button ref={buttonRef} size="sm" variant={isChosen ? 'fill' : 'outline'} aria-expanded={isChosen} data-testid={`tickets-line-act-${act}`} onClick={onPress}>{t(act)}</Button>;
}

function Since({ line, names, ticket, onOpen }: LineWorkProps & { ticket: string }) {
  return (
    <p className={cn('mt-2 text-body-lg leading-body-lg tabular-nums', SECONDARY)} data-testid="tickets-line-since">
      {names.sinceRich(line, (chunks) => <TextPress className="text-body-lg leading-body-lg tabular-nums" onClick={() => onOpen(ticket)}>{chunks}</TextPress>)}
    </p>
  );
}

function Draft({ line, line: { work }, root, map, names, act, mayWrite, onCancel, onMade, onWritten }: LineWorkProps & { act: LineAct; mayWrite: boolean; onCancel: () => void; onMade: (number: string) => void }) {
  const t = useTranslations('tickets.relations');
  const all = useTranslations('tickets');
  const saysId = useId();
  const proposed = t(`${act}Asked`, { a: names.inSentence(line.from), b: names.inSentence(line.to) });
  const [asked, setAsked] = useArrivalMemory(`tickets:line-draft:${root}:${line.key}:${act}`, proposed, (value) => value !== proposed && value.trim() !== '');
  const [isMaking, setMaking] = useState(false);
  const [failure, setFailure] = useState<'failed' | 'gone' | 'has-one' | 'not-nameable' | 'needs-map' | null>(null);
  const barred = whyBarred(work);
  const says = barred ? t(`barred.${barred}`) : !mayWrite || failure === 'has-one' ? t('lineTaken') : failure === 'gone' ? t('lineGone') : failure === 'not-nameable' || failure === 'needs-map' ? t(`barred.${failure}`) : failure ? all('newTicket.failed') : null;
  const over = charactersOver(asked);
  const make = async () => {
    setMaking(true);
    setFailure(null);
    const made = await writeTicketForLine(root, asked.trim(), { from: line.from, to: line.to, map });
    setMaking(false);
    if (made.kind === 'made') {
      setAsked(proposed);
      onMade(made.number);
      return;
    }
    setFailure(made.why);
    if (made.why !== 'gone') onWritten();
  };
  return (
    <LooseStub testId="tickets-line-draft" className="mt-4">
      <div className="pb-5.5 pl-6 pr-7 pt-4.5">
        <h3 className="mb-2.5 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)]">{all('again.makes')}</h3>
        <Textarea aria-label={all('again.makes')} aria-describedby={saysId} autoFocus autoGrow rows={2} maxRows={8} value={asked} onChange={(event) => setAsked(event.target.value)} />
        <p id={saysId} role={over > 0 ? 'alert' : undefined} className={cn('mt-2.5 text-body leading-body', over > 0 ? 'text-[color:var(--color-danger-text)]' : TERTIARY)}>
          {over > 0 ? all('newTicket.over', { most: MOST_CHARACTERS, over }) : t('holds', { n: Math.min(NAMED_BEHIND, line.changed) })}
        </p>
        {says ? <p role="alert" data-testid="tickets-line-failure" className="mt-2.5 text-body leading-body text-[color:var(--color-danger-text)]">{says}</p> : null}
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel} disabled={isMaking}>{all('newTicket.cancel')}</Button>
          <Button busy={isMaking} busyLabel={all('making')} disabled={!mayWrite || asked.trim() === '' || over > 0} onClick={() => void make()}>{all('make')}</Button>
        </div>
      </div>
    </LooseStub>
  );
}
