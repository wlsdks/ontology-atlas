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
import { ChangeRow } from './ChangeRow';
import { CodeBesideWords, type CodePiece } from './CodeBesideWords';
import { HistoryIsCut } from './HistoryIsCut';
import { wrapOf, type WikiWords } from './use-wiki-words';

const HEADING = 'text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
const QUIET = 'text-body leading-body text-[color:var(--color-text-tertiary)]';
/** Rows that one press adds. */
const ROWS_A_PRESS = 20;

type Read = Extract<WikiPartRead, { kind: 'read' }>;

/** A part of the code: what it is, and why it is as it is, each reason beside the code it wrote. */
export function PartPage({ part, read, hasFailed, openedAt, isReturn, words }: { part: WikiPart; read: Read | undefined; hasFailed: boolean; openedAt: string | undefined; isReturn: () => boolean; words: WikiWords }) {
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
        <Reasons read={read} openedAt={openedAt} isReturn={isReturn} words={words} />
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

const linesOf = (changes: readonly WikiChange[]) => changes.reduce((sum, { lines }) => sum + lines, 0);

function Reasons({ read, openedAt, isReturn, words }: { read: Read; openedAt: string | undefined; isReturn: () => boolean; words: WikiWords }) {
  const t = useTranslations('wikiParts.part');
  const focus = useFocusIntent();
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set(openedAt ? [openedAt] : []));
  const [pointed, setPointed] = useState<string | null>(null);
  const [asked, setAsked] = useState(0);
  const { reasons, repairs, restCount, lines } = read;
  // A change that was asked for by its commit is told before the others that no reason names.
  const rest = useMemo(() => {
    const wanted = read.rest.find(({ commit }) => commit === openedAt);
    return wanted ? [wanted, ...read.rest.filter((one) => one !== wanted)] : read.rest;
  }, [read.rest, openedAt]);
  const more = rest.slice(0, Math.max(asked, rest[0] !== undefined && rest[0].commit === openedAt ? 1 : 0));
  const left = restCount - more.length;
  const pieces = useMemo((): CodePiece[] => {
    const told = [...reasons, ...repairs, ...more];
    const others = lines - linesOf(told);
    const pieces: CodePiece[] = told.map(({ commit, lines, shapes }) => ({ key: commit, lines, shapes }));
    return others > 0 ? [...pieces, { key: REST, lines: others, shapes: rest.slice(more.length).flatMap(({ shapes }) => shapes), isRest: true }] : pieces;
    // `more` follows from `rest` and its length.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reasons, repairs, rest, more.length, lines]);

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
      total={lines}
      isOpen={opened.has(change.commit)}
      isPointed={pointed === change.commit}
      onTurn={() => turn(change.commit)}
      words={words}
    />
  ));
  const showMore = () => {
    const next = rest[more.length];
    setAsked(more.length + ROWS_A_PRESS);
    if (next) focus.focus(next.commit);
  };
  // Without a reason in words anywhere the changes stand by their titles, and the page says so.
  const isTitlesOnly = reasons.every(({ lead }) => lead === '') && repairs.length === 0;
  const heading = isTitlesOnly ? t('titles') : reasons.length > 0 ? t('why') : t('wrong');
  const canShowMore = more.length < rest.length;
  return (
    <>
      <div className="mt-6.5 flex items-baseline pb-2.5">
        <span className={cn('w-[calc(var(--wiki-code-w)+var(--wiki-join-w))] flex-none', QUIET)}>{t('now')}</span>
        <h2 className={cn('min-w-0 flex-1', HEADING)}>{heading}</h2>
        <span className={cn('flex-none pl-4', QUIET)}>{t('order')}</span>
      </div>
      <CodeBesideWords pieces={pieces} pointed={pointed} onPoint={setPointed}>
        <div ref={rowsBox} className="flex flex-col gap-2">
          {isTitlesOnly ? <p data-testid="wiki-titles-only" className={cn('pb-1', QUIET)}>{t('titlesNote')}</p> : null}
          {rows(reasons)}
          {repairs.length > 0 && reasons.length > 0 ? <h2 className={cn('mt-4.5 pb-0.5', HEADING)}>{t('wrong')}</h2> : null}
          {rows(repairs)}
          {rows(more)}
          {canShowMore ? (
            <button
              type="button"
              data-beside={REST}
              data-testid="wiki-rest"
              onClick={showMore}
              className={cn(
                'rounded-r-card pb-3 pl-5 pr-3.5 pt-2.75 text-left text-body leading-body text-[color:var(--color-indigo-accent)] outline-none transition-colors duration-[var(--motion-fast)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)] @max-[900px]/wiki:pl-4',
                pointed === REST ? 'bg-[color:var(--color-overlay-3)]' : 'bg-[color:var(--color-overlay-1)]',
              )}
            >
              {more.length === 0 ? t('rest', { count: left }) : t('restMore', { count: left })}
            </button>
          ) : null}
        </div>
      </CodeBesideWords>
      {read.isCut ? <HistoryIsCut className={cn('mt-4 max-w-160 text-pretty', QUIET)} /> : null}
      {read.filesUnread > 0 ? <p data-testid="wiki-files-unread" className={cn('mt-4', QUIET)}>{t('unread', { count: read.filesUnread })}</p> : null}
    </>
  );
}

const REST = 'rest';
