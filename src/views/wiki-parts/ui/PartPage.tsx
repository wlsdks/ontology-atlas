import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { topologyFocusAddress } from '@/entities/project';
import type { WikiChange } from '@/shared/contract/wiki';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { buttonVariants } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { DocumentPlaceMarks } from '@/widgets/docs-vault';

import type { WikiPart } from '../model/parts';
import type { WikiPartRead } from '../model/use-wiki';
import { ChangeRow, PART_COLUMNS, PART_LINES, PART_ROW_PRESS } from './ChangeRow';
import { HistoryIsCut } from './HistoryIsCut';
import { wrapOf, type WikiWords } from './use-wiki-words';

const HEADING = 'text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
const QUIET = 'text-body leading-body text-[color:var(--color-text-tertiary)]';
const TEXT_COLUMN = 'ml-40 @max-[900px]/wiki:ml-35';
/** Rows that one press adds. */
const ROWS_A_PRESS = 20;

type Read = Extract<WikiPartRead, { kind: 'read' }>;

/** A part of the code: what it is, and why it is as it is, each reason beside how many of its lines stand. */
export function PartPage({ part, read, hasFailed, openedAt, newest, isReturn, words }: { part: WikiPart; read: Read | undefined; hasFailed: boolean; openedAt: string | undefined; newest: WikiChange | undefined; isReturn: () => boolean; words: WikiWords }) {
  const t = useTranslations('wikiParts.part');
  const failed = useTranslations('wikiParts.failed');
  return (
    <article data-testid="wiki-part" data-part={part.key}>
      <PartHead part={part} />
      {hasFailed ? (
        <p role="status" data-testid="wiki-part-unread" className="mt-7 text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{failed('title')}. {failed('body')}</p>
      ) : read === undefined ? (
        <p role="status" className={cn('route-loading-in mt-7', QUIET)}>{t('reading')}</p>
      ) : read.lines === 0 ? (
        <p data-testid="wiki-part-gone" className="mt-7 text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{read.filesUnread > 0 ? t('unread', { count: read.filesUnread }) : t('gone')}</p>
      ) : read.isCut && read.reasons.length + read.repairs.length + read.rest.length === 0 ? (
        <HistoryIsCut className="mt-7 max-w-160 text-pretty text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]" />
      ) : (
        <Reasons read={read} openedAt={openedAt} newest={newest} isReturn={isReturn} words={words} />
      )}
    </article>
  );
}

function PartHead({ part }: { part: WikiPart }) {
  const t = useTranslations('wikiParts.part');
  const isConcept = part.place.kind === 'concept';
  const holder = 'block min-w-0 truncate text-body leading-body text-[color:var(--color-text-tertiary)]';
  return (
    <header className="flex items-start gap-6">
      <div className="relative min-w-0 flex-1">
        {isConcept ? <DocumentPlaceMarks kind="capability" holder={part.group ? 'domain' : null} /> : null}
        <div className="flex h-8 items-center">
          {!isConcept || !part.group ? <span className={holder}>{part.groupName}</span> : (
            <Link {...topologyFocusAddress(part.group)} className={cn(holder, 'rounded-chip hover:text-[color:var(--color-text-primary)]')}>{part.groupName}</Link>
          )}
        </div>
        <h1 className={cn('mt-1.5 text-balance text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]', isConcept ? 'text-display leading-display font-[var(--font-weight-strong)]' : 'font-mono text-question leading-question')}>{part.name}</h1>
        {part.definition ? <p className={cn('mt-1.5 max-w-160 text-pretty text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]', wrapOf(part.definition))}>{part.definition}</p> : null}
      </div>
      {isConcept ? <Link {...topologyFocusAddress(part.key)} data-testid="wiki-part-map" className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'flex-none')}>{t('map')}</Link> : null}
    </header>
  );
}

function Reasons({ read, openedAt, newest, isReturn, words }: { read: Read; openedAt: string | undefined; newest: WikiChange | undefined; isReturn: () => boolean; words: WikiWords }) {
  const t = useTranslations('wikiParts.part');
  const focus = useFocusIntent();
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set(openedAt ? [openedAt] : []));
  const [wanted, setWanted] = useState(openedAt);
  const [asked, setAsked] = useState(0);
  const { reasons, repairs, restCount, lines } = read;
  // A change that was asked for by its commit is told before the others that no reason names.
  const rest = useMemo(() => {
    const first = read.rest.find(({ commit }) => commit === wanted);
    return first ? [first, ...read.rest.filter((one) => one !== first)] : read.rest;
  }, [read.rest, wanted]);
  const more = rest.slice(0, Math.max(asked, rest[0] !== undefined && rest[0].commit === wanted ? 1 : 0));
  const left = restCount - more.length;
  const told = [...reasons, ...repairs, ...more];
  const most = Math.max(1, ...told.map((change) => change.lines));
  const others = lines - told.reduce((sum, change) => sum + change.lines, 0);

  const rowsBox = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (openedAt === undefined || isReturn()) return;
    rowsBox.current?.querySelector(`[data-commit="${openedAt}"]`)?.scrollIntoView?.({ block: 'center' });
  }, [openedAt, isReturn]);

  const turn = (commit: string) => setOpened((before) => {
    const after = new Set(before);
    if (!after.delete(commit)) after.add(commit);
    return after;
  });
  const rows = (changes: readonly WikiChange[]) => changes.map((change) => (
    <ChangeRow
      key={change.commit}
      ref={focus.target(change.commit)}
      change={change}
      most={most}
      isOpen={opened.has(change.commit)}
      onTurn={() => turn(change.commit)}
      words={words}
    />
  ));
  const showMore = () => {
    const next = rest[more.length];
    setAsked(more.length + ROWS_A_PRESS);
    if (next) focus.focus(next.commit);
  };
  const showNewest = (commit: string) => {
    setWanted(commit);
    setOpened((before) => new Set([...before, commit]));
    focus.focus(commit, { preventScroll: true, scroll: { block: 'center' } });
  };
  // The list marks a part with the day of this change, which seldom has the most lines.
  const isNewestBelow = newest !== undefined && newest.commit !== told[0]?.commit && [...reasons, ...repairs, ...rest].some(({ commit }) => commit === newest.commit);
  // Without a reason in words anywhere the changes stand by their titles, and the page says so.
  const isTitlesOnly = reasons.every(({ lead }) => lead === '') && repairs.length === 0;
  const heading = isTitlesOnly ? t('titles') : reasons.length > 0 ? t('why') : t('wrong');
  const canShowMore = more.length < rest.length;
  return (
    <>
      <div className={cn(PART_COLUMNS, 'mt-7 items-baseline pb-2.5')}>
        <span className={QUIET}>{t('now', { total: lines })}</span>
        <h2 className={HEADING}>{heading}</h2>
        {isNewestBelow ? (
          <button
            type="button"
            data-testid="wiki-newest"
            onClick={() => showNewest(newest.commit)}
            className="col-span-2 -mx-1.5 rounded-chip px-1.5 text-body leading-body text-[color:var(--color-indigo-accent)] outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
          >
            {t('newest', { day: words.day(newest.committedAt) })}
          </button>
        ) : null}
      </div>
      <div ref={rowsBox}>
        {isTitlesOnly ? <p data-testid="wiki-titles-only" className={cn('pb-3', TEXT_COLUMN, QUIET)}>{t('titlesNote')}</p> : null}
        {rows(reasons)}
        {repairs.length > 0 && reasons.length > 0 ? <h2 className={cn('pb-2.5 pt-6.5', TEXT_COLUMN, HEADING)}>{t('wrong')}</h2> : null}
        {rows(repairs)}
        {rows(more)}
        {canShowMore ? (
          <div className="border-t border-[color:var(--color-divider)]">
            <button type="button" data-testid="wiki-rest" onClick={showMore} className={cn(PART_COLUMNS, PART_ROW_PRESS, 'items-baseline pb-4 pt-3.5')}>
              <span className={PART_LINES}>{others > 0 ? t('lines', { count: others }) : null}</span>
              <span className="text-body-lg leading-body-lg text-[color:var(--color-indigo-accent)]">{more.length === 0 ? t('rest', { count: left }) : t('restMore', { count: left })}</span>
            </button>
          </div>
        ) : null}
      </div>
      {read.isCut ? <HistoryIsCut className={cn('mt-4 max-w-160 text-pretty', QUIET)} /> : null}
      {read.filesUnread > 0 ? <p data-testid="wiki-files-unread" className={cn('mt-4', QUIET)}>{t('unread', { count: read.filesUnread })}</p> : null}
    </>
  );
}
