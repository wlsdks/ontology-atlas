import { useRef, useState, type ReactNode } from 'react';
import { Check, ClipboardList, GitBranch, GitCommitHorizontal, GitMerge, Lightbulb, SquareCheckBig, UnfoldHorizontal, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { agentProductMark, agentProductName } from '@/entities/agent-usage';
import type { CommitMade, OpenedTicket } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { useRowGlide } from '@/shared/lib/list-rows/use-row-glide';
import { AuthoredText } from '@/shared/ui/authored-text/authored-text';
import { controlClass } from '@/shared/ui/control-class';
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
  checked: Check,
  committed: GitCommitHorizontal,
  closed: SquareCheckBig,
  merged: GitMerge,
};

/** What is learned or changed on the way, between the stages a ticket passes through. */
const ON_THE_WAY: ReadonlySet<TicketEvent['kind']> = new Set(['widened', 'went-on', 'found', 'checked']);

const COMMIT_ROW = 'flex w-full min-w-0 items-baseline gap-4 rounded-none px-3 py-2 text-body-lg leading-body-lg';

const CommitWords = ({ commit, subject }: Pick<CommitMade, 'commit' | 'subject'>) => (
  <>
    <span className={cn('min-w-0 flex-1 break-words', SECONDARY)}>{subject}</span>
    <span className={cn('flex-none font-mono text-code leading-body-lg', TERTIARY)}>{commit.slice(0, 8)}</span>
  </>
);

const Branch = ({ name }: { name: string }) => <span className="break-all font-mono text-code leading-body-lg">{name}</span>;

function Commits({ commits, opensGit }: { commits: readonly CommitMade[]; opensGit: boolean }) {
  const t = useTranslations('tickets');
  const [isWhole, setWhole] = useState(false);
  const hidden = commits.length - COMMITS_AT_FIRST;
  return (
    <div className="mt-1.5 max-w-[44rem] overflow-hidden rounded-card border border-[color:var(--color-border-strong)]">
      <ul>
        {(isWhole ? commits : commits.slice(0, COMMITS_AT_FIRST)).map(({ commit, subject }) => (
          <li key={commit} className="border-t border-[color:var(--color-border-soft)] first:border-t-0">
            {opensGit ? <Link to="/$locale/git/" search={{ commit }} className={controlClass({ shape: 'row', className: COMMIT_ROW })}><CommitWords commit={commit} subject={subject} /></Link> : <div className={COMMIT_ROW}><CommitWords commit={commit} subject={subject} /></div>}
          </li>
        ))}
      </ul>
      {hidden > 0 ? <div className="border-t border-[color:var(--color-border-soft)] px-3 py-2"><TextPress aria-expanded={isWhole} onClick={() => setWhole(!isWhole)}>{isWhole ? t('whyLess') : t('whyMore', { count: hidden })}</TextPress></div> : null}
    </div>
  );
}

function Told({ event, opensGit, words }: { event: TicketEvent; opensGit: boolean; words: TicketWords }) {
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
    case 'found': return (
      <ul className={cn('flex flex-col gap-1.5', SECONDARY)}>
        {event.texts.map((text, index) => <li key={text}><AuthoredText text={text} codeClassName="font-mono text-body" />{index === event.texts.length - 1 ? <ByAgent agent={event.by} /> : null}</li>)}
      </ul>
    );
    case 'checked': return (
      <ul className={cn('flex flex-col gap-1.5', SECONDARY)}>
        {event.looks.map(({ text, how }, index) => (
          <li key={`${index} ${text}`}>
            <AuthoredText text={text} codeClassName="font-mono text-body" />
            {index === event.looks.length - 1 ? <ByAgent agent={event.by} /> : null}
            {how ? <span className={cn('block', TERTIARY)}><AuthoredText text={how} codeClassName="font-mono text-code" /></span> : null}
          </li>
        ))}
      </ul>
    );
    case 'committed': return <Commits commits={event.commits} opensGit={opensGit} />;
    case 'closed': return <span className={SECONDARY}>{[...(event.of > 0 ? [t('met', { met: event.met, of: event.of })] : []), ...(event.left > 0 ? [t('left', { count: event.left })] : [])].join(' · ')}</span>;
    case 'merged': {
      if (!event.commit) return null;
      const [hash, look] = [event.commit.slice(0, 8), cn('font-mono text-code leading-body-lg', TERTIARY)];
      return opensGit ? <Link to="/$locale/git/" search={{ commit: event.commit }} className={cn(look, 'hover:text-[color:var(--color-text-primary)]')}>{hash}</Link> : <span className={look}>{hash}</span>;
    }
  }
}

/** One thing on the line of time: what a ticket passes through stands on a disc, what is learned on the way is a bare mark. */
function Row({ id, mark, isStage, time, name, children }: { id: string; mark: ReactNode; isStage: boolean; time: ReactNode; name: string; children: ReactNode }) {
  return (
    <li data-glide={id} className="group/event motion-swap-in col-span-full grid grid-cols-subgrid items-start text-body-lg leading-body-lg">
      <span className={cn('whitespace-nowrap pt-0.75 text-right text-body leading-body-lg tabular-nums', TERTIARY)}>{time}</span>
      <span aria-hidden className="relative flex h-full w-7 justify-center">
        <span className="absolute inset-y-0 w-px bg-[color:var(--color-border-strong)] group-first/event:top-3 group-last/event:bottom-auto group-last/event:h-3" />
        <span className={cn('relative flex size-7 items-center justify-center rounded-full', isStage ? 'border border-[color:var(--color-border-strong)] bg-[color:var(--color-frame)] text-[color:var(--color-text-primary)]' : cn('bg-[color:var(--color-elevated)]', TERTIARY))}>{mark}</span>
      </span>
      <div className="min-w-0 max-w-[52rem] break-words pb-7 pl-1 pt-0.75 group-last/event:pb-0">
        <h3 className="font-[var(--font-weight-emphasis)]">{name}</h3>
        {children}
      </div>
    </li>
  );
}

const keyOf = (event: TicketEvent) => (event.kind === 'committed' ? `committed ${event.commits.at(-1)!.commit}` : `${event.kind} ${event.at} ${event.kind === 'found' ? event.texts[0] : event.kind === 'checked' ? event.looks[0]!.text : ''}`);

/** All that happened to a ticket and who did it on one line of time, the newest first. A new thing pushes the others down, and a time is said once. */
export function TicketHistory({ ticket, opensGit, words }: { ticket: OpenedTicket; opensGit: boolean; words: TicketWords }) {
  const t = useTranslations('tickets.history');
  const events = ticketHistory(ticket).toReversed();
  const agent = agentProductMark(ticket.row.agent);
  const list = useRef<HTMLOListElement>(null);
  useRowGlide(list, events.map(keyOf).join('\n'));
  return (
    <ol ref={list} data-testid="ticket-history" className="mt-6 grid grid-cols-[max-content_max-content_minmax(0,1fr)] gap-x-3">
      {events.map((event, index) => {
        const Mark = MARKS[event.kind];
        const time = words.clock(event.at);
        const isSaid = index > 0 && words.clock(events[index - 1]!.at) === time;
        return (
          <Row key={keyOf(event)} id={keyOf(event)} isStage={!ON_THE_WAY.has(event.kind)} time={isSaid ? <span className="sr-only">{time}</span> : time} name={event.kind === 'committed' ? t('committed', { count: event.commits.length }) : t(event.kind)} mark={event.kind === 'began' && agent ? <MakerMark src={agent} size="control" ink="primary" /> : <Mark size={ICON_SIZE.md} />}>
            <Told event={event} opensGit={opensGit} words={words} />
          </Row>
        );
      })}
    </ol>
  );
}
