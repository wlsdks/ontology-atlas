import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import type { CitedCode, CitedPlace } from '@/shared/contract/document-recheck';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { scrollEdgeMask, useScrollEdges } from '@/shared/lib/overlays/use-scroll-edges';
import { RowButton } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { pairedLines, unfolded, type PairedRow, type SideLine } from '../../model/paired-lines';
import type { RecheckRow } from '../../model/recheck';
import type { RowChanges } from '../../model/recheck-changes';
import { citedCount } from '../../model/review-queue';
import type { RecheckBoard } from '../../model/use-recheck-board';
import { ChangedFiles } from './ChangedFiles';
import { FOLDED_QUESTION } from './folded-question';
import { shortDate } from './recheck-copy';

const COMMITS_SHOWN = 3;
const NOTE = 'px-5 py-3 text-body text-[color:var(--color-text-secondary)] [word-break:keep-all]';
const SIDES = 'grid grid-cols-2';
const RIGHT = 'border-l border-[color:var(--color-divider)]';
const SIDE = 'grid min-w-0 grid-cols-[3.25rem_minmax(0,1fr)]';

/** One sentence on how much of the evidence changed, and the commits that did it. */
export function WhatChanged({ row, board, code, isRead, isUnread }: { row: RecheckRow; board: RecheckBoard; code: CitedCode | null; isRead: boolean; isUnread: boolean }) {
  const t = useTranslations('changeBriefing.review');
  const recheck = useTranslations('changeBriefing.recheck');
  const locale = useLocale();
  const [showsAll, setShowsAll] = useState(false);
  if (row.reason !== 'stale' && !row.alsoMoved) return null;
  const told = board.triage.changes.get((row.behind ?? row).commit ?? '');
  const changes = board.changesOf(row);
  const removals = [...new Map((code?.places ?? []).flatMap(({ removedBy }) => (removedBy ? [[removedBy.commit, removedBy] as const] : []))).values()];
  const last = told ? [{ commit: told.commit, subject: told.title, committedAt: told.committedAt }] : [];
  const commits = changes?.commits ?? (removals.length > 0 ? removals : last);
  const shown = showsAll ? commits : commits.slice(0, COMMITS_SHOWN);
  const count = citedCount(code ?? undefined);
  const said = (): string => {
    if (row.pathGone) return t('evidence.gone');
    if (isUnread) return t('evidence.unread');
    if (count === null) return t('evidence.noLines');
    if (count.changed > 0) return t(count.changed === count.total ? 'evidence.all' : 'evidence.some', count);
    return count.added > 0 ? t('evidence.added', count) : t('evidence.same', count);
  };
  return <div className={cn('mt-5 grid grid-cols-[fit-content(14rem)_minmax(0,1fr)] gap-x-6 @min-[64rem]/code:grid-cols-[fit-content(28rem)_minmax(0,1fr)] @min-[64rem]/code:gap-x-8 text-body', FOLDED_QUESTION.changed)}>
    <p data-testid="review-evidence" className="text-[color:var(--color-text-secondary)] [word-break:keep-all]">{isRead ? said() : recheck('linesReading')}</p>
    <ul className="min-w-0 space-y-1">
      {shown.map(({ commit, subject, committedAt }) => <li key={commit} data-testid="recheck-commit" className="grid grid-cols-[5rem_minmax(0,1fr)]">
        <time dateTime={committedAt} className="text-[color:var(--color-text-tertiary)]">{shortDate(locale, new Date(committedAt))}</time>
        <span className="text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{subject}</span>
      </li>)}
      {changes?.areCommitsRead && changes.commits === null ? <li className="text-[color:var(--color-text-tertiary)]">{recheck('commitsUnread')}</li> : null}
      {commits.length > shown.length ? <li><RowButton size="sm" hoverInk="strong" className="h-6 w-auto pl-20 text-label" onClick={() => setShowsAll(true)}>{recheck('moreCommits', { count: commits.length - shown.length })}</RowButton></li> : null}
    </ul>
  </div>;
}

/** The cited lines as they were beside what they are; for a document that cites none, every change of its files. */
export function CitedEvidence({ row, code, isRead, changes }: { row: RecheckRow; code: CitedCode | null; isRead: boolean; changes: RowChanges | null }) {
  const t = useTranslations('changeBriefing.review');
  const recheck = useTranslations('changeBriefing.recheck');
  const count = citedCount(code ?? undefined);
  const isUntouched = count !== null && count.changed + count.added === 0;
  // The most changed place first: it is the likeliest to answer.
  const ordered = useMemo(() => [...(code?.places ?? [])].sort((one, other) => other.changed + other.added - one.changed - one.added), [code]);
  const showsFiles = isRead && changes !== null && (ordered.length === 0 || isUntouched);
  if (isRead && ordered.length === 0 && changes === null && !row.pathGone) return null;
  const body = (): ReactNode => {
    if (!isRead) return <p role="status" className={NOTE}>{recheck('linesReading')}</p>;
    return <>
      {ordered.map((place) => <Place key={`${place.path}:${place.start}`} place={place} comparedAt={code!.comparedAt} opensUnchanged={isUntouched} />)}
      {row.pathGone && ordered.length === 0 ? <p className={NOTE}><span className="font-mono text-label">{row.path}</span> · {recheck('fileGone')}</p> : null}
      {showsFiles ? <ChangedFiles changes={changes} /> : null}
    </>;
  };
  return <CodeBox label={t('codeLabel')}>{body()}</CodeBox>;
}

/**
 * As high as its code, up to the room the pane leaves under the question; past that the code scrolls in the
 * frame and fades where more follows. The top never fades: a file's heading stays there.
 */
function CodeBox({ label, children }: { label: string; children: ReactNode }) {
  const scroller = useRef<HTMLElement>(null);
  const edges = useScrollEdges(scroller);
  return <div data-testid="review-code" className={cn('flex max-h-[max(20rem,calc(100cqh_-_var(--review-question-room)))] flex-none flex-col overflow-hidden [--review-question-room:15rem] @min-[64rem]/code:[--review-question-room:11.5rem] @max-[44rem]/code:[--review-question-room:14rem] rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]', FOLDED_QUESTION.code)}>
    <section ref={scroller} aria-label={label} tabIndex={0} style={scrollEdgeMask(edges === 'top' ? null : edges && 'bottom')} className="min-h-0 flex-1 overflow-y-auto rounded-panel outline-offset-[-2px]">{children}</section>
  </div>;
}

function Place({ place, comparedAt, opensUnchanged }: { place: CitedPlace; comparedAt: string | null; opensUnchanged: boolean }) {
  const t = useTranslations('changeBriefing.review');
  const briefing = useTranslations('changeBriefing');
  const locale = useLocale();
  const rows = useMemo(() => (place.patch === null ? [] : pairedLines(place.patch)), [place.patch]);
  const isUnchanged = place.pathNow !== null && place.changed + place.added === 0;
  const isEmptyNow = rows.every((row) => row.kind !== 'fold' && row.now === null);
  const lines = `${place.path}:${place.start}–${place.end}`;
  if (place.refused) return <PlaceNote path={lines}>{briefing('patchWithheld')}</PlaceNote>;
  if (place.patch === null) return <PlaceNote path={lines}>{isUnchanged ? t('placeSame') : briefing('lastWork.linesUnread')}</PlaceNote>;
  if (isUnchanged) return <UnchangedPlace path={place.pathNow!} lines={unfolded(rows).flatMap((row) => (row.kind === 'fold' || row.now === null ? [] : [row.now]))} startsOpen={opensUnchanged} />;
  return <div data-testid="review-place" className="border-b border-[color:var(--color-divider)] last:border-b-0">
    <div className={cn(SIDES, 'sticky top-0 border-b border-[color:var(--color-divider)] bg-[color:var(--color-panel)]')}>
      <SideHeading title={comparedAt === null ? t('codeThen') : t('codeOf', { date: shortDate(locale, new Date(comparedAt)) })} path={place.path} />
      <SideHeading title={t(place.pathNow === null ? 'codeGone' : isEmptyNow ? 'codeLeft' : 'codeNow')} path={place.pathNow} className={RIGHT} />
    </div>
    <div className="font-mono text-label leading-body">{rows.map((row, at) => <PairedLine key={at} row={row} />)}</div>
  </div>;
}

/** Cited lines nobody touched: what the description still stands on, said once rather than on two sides. */
function UnchangedPlace({ path, lines, startsOpen }: { path: string; lines: readonly SideLine[]; startsOpen: boolean }) {
  const t = useTranslations('changeBriefing.review');
  const where = `${path}:${lines[0]?.number}–${lines.at(-1)?.number}`;
  const [isOpen, setIsOpen] = useState(startsOpen);
  return <div data-testid="review-place-kept" className="border-b border-[color:var(--color-divider)] last:border-b-0">
    <RowButton size="sm" hoverInk="strong" hoverSurface="lift" aria-expanded={isOpen} className="min-h-10 rounded-none px-5 text-body" onClick={() => setIsOpen(!isOpen)}>
      <ChevronRight size={ICON_SIZE.sm} aria-hidden className={cn('flex-none transition-transform', isOpen && 'rotate-90')} />
      <span className="flex-none">{t('placeSame')}</span>
      <span className="truncate font-mono text-label text-[color:var(--color-text-tertiary)]" title={where}>{where}</span>
    </RowButton>
    {isOpen ? <div className="border-t border-[color:var(--color-divider)] font-mono text-label leading-body">
      {lines.map((line) => <Side key={line.number} line={line} tone="kept" />)}
    </div> : null}
  </div>;
}

function PlaceNote({ path, children }: { path: string; children: ReactNode }) {
  return <p data-testid="review-place-note" className="border-b border-[color:var(--color-divider)] px-5 py-3 text-body text-[color:var(--color-text-secondary)] last:border-b-0">
    <span className="font-mono text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{path}</span> · {children}
  </p>;
}

function SideHeading({ title, path, className }: { title: string; path: string | null; className?: string }) {
  return <p className={cn('flex min-h-10 min-w-0 items-center gap-3 px-5 text-body', className)}>
    <span className="flex-none font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{title}</span>
    {path === null ? null : <span className="truncate font-mono text-label text-[color:var(--color-text-tertiary)]" title={path}>{path}</span>}
  </p>;
}

function PairedLine({ row }: { row: PairedRow }) {
  const t = useTranslations('changeBriefing.review');
  const [isOpen, setIsOpen] = useState(false);
  if (row.kind === 'fold') return isOpen ? row.rows.map((folded, at) => <PairedLine key={at} row={folded} />)
    : <RowButton size="sm" data-testid="review-fold" hoverInk="strong" hoverSurface="lift" className="min-h-7 rounded-none bg-[color:var(--color-overlay-1)] pl-[3.25rem] font-sans text-label" onClick={() => setIsOpen(true)}>{t('unfold', { count: row.rows.length })}</RowButton>;
  const isChanged = row.kind === 'changed';
  return <div data-line={row.kind} className={SIDES}>
    <Side line={row.before} tone={isChanged ? 'removed' : 'same'} />
    <Side line={row.now} tone={isChanged ? 'added' : 'same'} className={RIGHT} />
  </div>;
}

const TONES = {
  kept: { line: 'text-[color:var(--color-text-secondary)]', word: '' },
  same: { line: 'text-[color:var(--color-text-tertiary)]', word: '' },
  removed: { line: 'bg-[color:var(--color-danger-a12)] text-[color:var(--color-text-primary)]', word: 'bg-[color:var(--color-danger-a32)]' },
  added: { line: 'bg-[color:var(--color-success-a12)] text-[color:var(--color-text-primary)]', word: 'bg-[color:var(--color-success-a35)]' },
} as const;

function Side({ line, tone, className }: { line: SideLine | null; tone: keyof typeof TONES; className?: string }) {
  if (line === null) return <div className={className} />;
  const colors = TONES[tone];
  return <div data-side={tone} className={cn(SIDE, colors.line, className)}>
    <span aria-hidden className="select-none pr-3 text-right text-[color:var(--color-text-tertiary)]">{line.number}</span>
    <span className="whitespace-pre-wrap pr-4 [overflow-wrap:anywhere] [tab-size:2]">{line.runs.map(({ text, isChanged }, at) => (isChanged ? <mark key={at} className={cn('text-inherit', colors.word)}>{text}</mark> : <span key={at}>{text}</span>))}</span>
  </div>;
}
