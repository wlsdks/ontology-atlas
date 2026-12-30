import { useMemo, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { topologyFocusAddress } from '@/entities/project';
import type { WikiChange } from '@/shared/contract/wiki';
import { cn } from '@/shared/lib/cn';
import { buttonVariants } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { DocumentPlaceMarks } from '@/widgets/docs-vault';

import type { TicketLine } from '../model/from-tickets';
import { useRest } from '../model/kept-reading';
import type { WikiPart } from '../model/parts';
import type { WikiPartRead } from '../model/use-wiki';
import { ChangeSection } from './ChangeSection';
import { FromTickets } from './FromTickets';
import { HistoryIsCut } from './HistoryIsCut';
import { OnePane, ReadingPanes, type TitleGroup } from './ReadingPanes';
import { Words } from './Words';
import { wrapOf, type WikiWords } from './use-wiki-words';

const QUIET = 'text-body leading-body text-[color:var(--color-text-tertiary)]';
const SENTENCE = 'text-pretty text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]';
/** Titles that one press adds. */
const ROWS_A_PRESS = 20;
const REST_AT_FIRST = { isOpen: null, asked: ROWS_A_PRESS };
const TICKETS = 'tickets';

type Read = Extract<WikiPartRead, { kind: 'read' }>;

interface PartPageProps {
  part: WikiPart;
  read: Read | undefined;
  hasFailed: boolean;
  tickets: readonly TicketLine[];
  /** The change this was opened for. */
  openedAt: string | undefined;
  scrollKey: string;
  isAway: boolean;
  words: WikiWords;
}

/** A part of the code: what it is and the titles of its changes, and beside them why each was made. */
export function PartPage({ part, read, hasFailed, tickets, openedAt, scrollKey, isAway, words }: PartPageProps) {
  const t = useTranslations('wikiParts.part');
  const failed = useTranslations('wikiParts.failed');
  const head = <PartHead part={part} />;
  const says = (testId: string, sentence: ReactNode) => <OnePane isAway={isAway} head={head}><p role="status" data-testid={testId} className={SENTENCE}>{sentence}</p></OnePane>;
  return (
    <div data-testid="wiki-part" data-part={part.key} className="contents">
      {hasFailed ? says('wiki-part-unread', `${failed('title')}. ${failed('body')}`)
        : read?.lines === 0 ? says('wiki-part-gone', read.filesUnread > 0 ? t('unread', { count: read.filesUnread }) : t('gone'))
        : read?.isCut && read.reasons.length + read.repairs.length + read.rest.length === 0 ? <OnePane isAway={isAway} head={head}><HistoryIsCut className={SENTENCE} /></OnePane>
        : <Changes part={part} head={head} read={read} tickets={tickets} openedAt={openedAt} scrollKey={scrollKey} isAway={isAway} words={words} />}
    </div>
  );
}

function PartHead({ part }: { part: WikiPart }) {
  const t = useTranslations('wikiParts.part');
  const isConcept = part.place.kind === 'concept';
  const holder = cn('block min-w-0 truncate', QUIET);
  const name = isConcept || !part.groupName ? part.name : part.name.slice(part.groupName.length + 1);
  return (
    <header className="relative">
      {isConcept ? <DocumentPlaceMarks kind="capability" holder={part.group ? 'domain' : null} /> : null}
      <div className="flex min-h-8 items-center justify-between gap-3">
        {isConcept && part.group ? (
          <Link {...topologyFocusAddress(part.group)} className={cn(holder, 'rounded-chip hover:text-[color:var(--color-text-primary)]')}>{part.groupName}</Link>
        ) : <span title={part.groupName} className={cn(holder, !isConcept && 'font-mono text-code')}>{part.groupName}</span>}
        {isConcept ? <Link {...topologyFocusAddress(part.key)} data-testid="wiki-part-map" className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'flex-none')}>{t('map')}</Link> : null}
      </div>
      <h1 className={cn('mt-1.75 text-balance text-question leading-question font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]', !isConcept && 'font-mono')}>{name}</h1>
      {part.definition ? <p className={cn('mt-1.5 text-pretty', QUIET, wrapOf(part.definition))}><Words text={part.definition} /></p> : null}
    </header>
  );
}

const NONE: readonly WikiChange[] = [];

function Changes({ part, head, read, tickets, openedAt, scrollKey, isAway, words }: Omit<PartPageProps, 'hasFailed'> & { head: ReactNode }) {
  const t = useTranslations('wikiParts.part');
  const tTickets = useTranslations('wikiParts.tickets');
  const reasons = read?.reasons ?? NONE;
  const repairs = read?.repairs ?? NONE;
  const restCount = read?.restCount ?? 0;
  // A change that was asked for by its commit is told before the others that no reason names.
  const rest = useMemo(() => {
    const all = read?.rest ?? NONE;
    const first = all.find(({ commit }) => commit === openedAt);
    return first ? [first, ...all.filter((one) => one !== first)] : all;
  }, [read?.rest, openedAt]);
  const holdsWanted = openedAt !== undefined && rest[0]?.commit === openedAt;
  const [shownRest, setShownRest] = useRest(scrollKey, REST_AT_FIRST);
  const isRestOpen = shownRest.isOpen ?? holdsWanted;
  const more = rest.slice(0, shownRest.asked);
  const byCommit = new Map([...reasons, ...repairs, ...more].map((change) => [change.commit, change]));
  const titles = (changes: readonly WikiChange[]) => changes.map(({ commit, title }) => ({ id: commit, name: title.replaceAll('`', '') }));
  // Without a reason in words anywhere the changes stand by their titles, and the page says so.
  const isTitlesOnly = read !== undefined && reasons.every(({ lead }) => lead === '') && repairs.length === 0;
  const added = Math.min(ROWS_A_PRESS, rest.length - more.length);
  const groups: TitleGroup[] = [
    { key: 'why', heading: isTitlesOnly ? t('titles') : t('why'), titles: titles(reasons) },
    { key: 'wrong', heading: t('wrong'), titles: titles(repairs) },
    { key: TICKETS, heading: tTickets('title'), titles: tickets.length > 0 ? [{ id: TICKETS, name: tTickets('title') }] : [], count: t('count', { count: tickets.length }), isOneSection: true },
    {
      key: 'rest',
      heading: t('others'),
      titles: titles(more),
      count: t('count', { count: restCount }),
      fold: {
        isOpen: isRestOpen,
        onTurn: () => setShownRest({ ...shownRest, isOpen: !isRestOpen }),
        more: added > 0 ? { label: t('restMore', { count: added }), onPress: () => setShownRest({ ...shownRest, asked: shownRest.asked + ROWS_A_PRESS }) } : null,
      },
    },
  ];
  return (
    <ReadingPanes
      name={part.name}
      scrollKey={scrollKey}
      isAway={isAway}
      head={head}
      groups={read ? groups.filter((group) => group.titles.length > 0) : []}
      wanted={openedAt}
      note={read === undefined ? <p role="status" className={cn('route-loading-in flex min-h-8 items-center', QUIET)}>{t('reading')}</p> : isTitlesOnly ? <p data-testid="wiki-titles-only" className={cn('pb-3', QUIET)}>{t('titlesNote')}</p> : null}
      foot={read?.isCut || (read?.filesUnread ?? 0) > 0 ? (
        <div className={cn('mt-8 space-y-3 border-t border-[color:var(--color-divider)] pt-6 text-pretty', QUIET)}>
          {read?.isCut ? <HistoryIsCut /> : null}
          {read && read.filesUnread > 0 ? <p data-testid="wiki-files-unread">{t('unread', { count: read.filesUnread })}</p> : null}
        </div>
      ) : null}
      renderSection={(id, headingRef) => {
        const change = byCommit.get(id);
        if (!change) return <FromTickets lines={tickets} headingRef={headingRef} />;
        return (
          <ChangeSection
            change={change}
            headingRef={headingRef}
            saysNoReason={!isTitlesOnly}
            over={<span className="tabular-nums">{words.day(change.committedAt)}</span>}
            action={<Link to="/$locale/git/" search={{ tab: 'history', commit: change.commit }} data-testid="wiki-change-git" className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), '-mr-3 flex-none px-3 text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)]')}>{t('git')}</Link>}
          />
        );
      }}
    />
  );
}
