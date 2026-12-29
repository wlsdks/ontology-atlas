import { useState, type ReactNode } from 'react';
import { ClipboardList, GitBranch, GitCommitHorizontal, GitMerge, Lightbulb, SquareCheckBig, UnfoldHorizontal, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { agentProductMark, agentProductName } from '@/entities/agent-usage';
import type { CommitMade, OpenedTicket } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { AuthoredText } from '@/shared/ui/authored-text/authored-text';
import { TextPress } from '@/shared/ui/controls/text-press';
import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { ticketHistory, type TicketEvent } from '../../model/ticket-history';
import { ByAgent } from '../TicketMarks';
import type { TicketWords } from '../use-ticket-words';

const TERTIARY = 'text-[color:var(--color-text-tertiary)]';
const SECONDARY = 'text-[color:var(--color-text-secondary)]';
/** Past this many commits in a row the rest wait for a press. */
const COMMITS_AT_FIRST = 4;

const MARKS: Readonly<Record<TicketEvent['kind'], LucideIcon>> = {
  written: ClipboardList,
  began: ClipboardList,
  widened: UnfoldHorizontal,
  'went-on': GitBranch,
  found: Lightbulb,
  committed: GitCommitHorizontal,
  closed: SquareCheckBig,
  merged: GitMerge,
};

const Branch = ({ name }: { name: string }) => <span className="break-all font-mono text-code leading-body-lg">{name}</span>;

function Commits({ commits }: { commits: readonly CommitMade[] }) {
  const t = useTranslations('tickets');
  const [isWhole, setWhole] = useState(false);
  const hidden = commits.length - COMMITS_AT_FIRST;
  return (
    <>
      <ul>
        {(isWhole ? commits : commits.slice(0, COMMITS_AT_FIRST)).map(({ commit, subject }) => (
          <li key={commit} className="flex min-w-0 gap-2.5">
            <Link to="/$locale/git/" search={{ commit }} className={cn('flex-none font-mono text-code leading-body-lg hover:text-[color:var(--color-text-primary)]', TERTIARY)}>{commit.slice(0, 8)}</Link>
            <span className={cn('min-w-0 break-words', SECONDARY)}>{subject}</span>
          </li>
        ))}
      </ul>
      {hidden > 0 ? <TextPress aria-expanded={isWhole} onClick={() => setWhole(!isWhole)}>{isWhole ? t('whyLess') : t('whyMore', { count: hidden })}</TextPress> : null}
    </>
  );
}

function Told({ event, words }: { event: TicketEvent; words: TicketWords }) {
  const t = useTranslations('tickets.history');
  switch (event.kind) {
    case 'written': return null;
    case 'began': return (
      <span className={SECONDARY}>
        {event.agent ? <span className="mr-2.5">{agentProductName(event.agent) ?? event.agent}</span> : null}
        {event.branch ? <Branch name={event.branch} /> : null}
        {event.places.length > 0 ? <span className={cn('block', TERTIARY)}>{event.places.map(words.place).join(', ')}</span> : null}
      </span>
    );
    case 'widened': return <span className={SECONDARY}><AuthoredText text={event.why} codeClassName="font-mono text-body" /><ByAgent agent={event.by} /><span className={cn('block', TERTIARY)}>{event.places.map(words.place).join(', ')}</span></span>;
    case 'went-on': return <span className={SECONDARY}><Branch name={event.branch} />{event.from ? <span className={cn('ml-2.5', TERTIARY)}>{t.rich('from', { branch: () => <Branch name={event.from!} /> })}</span> : null}</span>;
    case 'found': return <span className={SECONDARY}><AuthoredText text={event.text} codeClassName="font-mono text-body" /><ByAgent agent={event.by} /></span>;
    case 'committed': return <Commits commits={event.commits} />;
    case 'closed': return <span className={SECONDARY}>{[...(event.of > 0 ? [t('met', { met: event.met, of: event.of })] : []), ...(event.left > 0 ? [t('left', { count: event.left })] : [])].join(' · ')}</span>;
    case 'merged': return event.commit ? <Link to="/$locale/git/" search={{ commit: event.commit }} className={cn('font-mono text-code leading-body-lg hover:text-[color:var(--color-text-primary)]', TERTIARY)}>{event.commit.slice(0, 8)}</Link> : null;
  }
}

function Row({ mark, time, name, children }: { mark: ReactNode; time: string; name: string; children: ReactNode }) {
  return (
    <li className="motion-swap-in col-span-full grid grid-cols-subgrid items-start border-t border-[color:var(--color-border-soft)] py-2.75 text-body-lg leading-body-lg first:border-t-0">
      <span className={cn('whitespace-nowrap text-body leading-body-lg tabular-nums', TERTIARY)}>{time}</span>
      <span aria-hidden className={cn('flex h-(--leading-body-lg) w-4 items-center justify-center', TERTIARY)}>{mark}</span>
      <h3 className="whitespace-nowrap font-[var(--font-weight-emphasis)]">{name}</h3>
      <div className="min-w-0 max-w-[52rem] break-words">{children}</div>
    </li>
  );
}

const keyOf = (event: TicketEvent) => (event.kind === 'committed' ? `committed ${event.commits.at(-1)!.commit}` : `${event.kind} ${event.at} ${event.kind === 'found' ? event.text : ''}`);

/** All that happened to a ticket and who did it, the newest first. */
export function TicketHistory({ ticket, words }: { ticket: OpenedTicket; words: TicketWords }) {
  const t = useTranslations('tickets.history');
  const events = ticketHistory(ticket).toReversed();
  const agent = agentProductMark(ticket.row.agent);
  return (
    <ol data-testid="ticket-history" className="mt-2 grid grid-cols-[max-content_max-content_max-content_minmax(0,1fr)] gap-x-4">
      {events.map((event) => {
        const Mark = MARKS[event.kind];
        return (
          <Row key={keyOf(event)} time={words.clock(event.at)} name={event.kind === 'committed' ? t('committed', { count: event.commits.length }) : t(event.kind)} mark={event.kind === 'began' && agent ? <MakerMark src={agent} size="control" /> : <Mark size={ICON_SIZE.lg} />}>
            <Told event={event} words={words} />
          </Row>
        );
      })}
    </ol>
  );
}
