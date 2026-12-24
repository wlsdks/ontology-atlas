import type { ReactNode } from 'react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { DrawnCheck } from '@/shared/motion/status-glyphs/DrawnCheck';
import { WorkGlyph } from '@/shared/motion/status-glyphs/WorkGlyph';
import { Button, RowButton } from '@/shared/ui';
import { AgeFigure } from '@/shared/ui/measure';

import { askedAndWhy } from '../model/asked-and-why';
import { conceptNameOf, forYouRowKey, forYouWaitingSince, sharedSince, waitAge, waitWeight, type ForYouGroups, type ForYouKeptRow, type ForYouQuestionRow, type ForYouRow, type WaitWeight } from '../model/for-you-row';
import { cutOffWords } from './cut-off-text';
import { kindTitle, subLineOf } from './harness-text';
import { QUESTION_GROUP, type RowMark } from '../model/answer-turn';
import { RowGlyph } from './row-glyph';
import { useRowPresence, type RowPhase } from './row-presence';
import { AGE_SLOT, AroundAge } from './stage-parts';

/** Each group draws this many rows, and this many more at each press. */
export const GROUP_PAGE = 40;

/**
 * The questions and the documents to decide each draw only this many at first: neither carries an
 * age yet, so a long list of them would push the decisions with one out of sight.
 */
export const QUESTIONS_FIRST = 3;

/** The title's weight and ink by the row's age: a stopped agent and a week-old row lead; the open row takes primary ink. */
const TITLE_INK: Record<WaitWeight | 'none', string> = {
  stopped: 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]',
  week: 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]',
  days: 'font-[var(--font-weight-signature)] text-[color:var(--color-text-secondary)]',
  fresh: 'font-[var(--font-weight-signature)] text-[color:var(--color-text-secondary)]',
  none: 'font-[var(--font-weight-signature)] text-[color:var(--color-text-secondary)]',
};

const AGE_INK: Record<WaitWeight, string> = {
  // The amber of a stopped agent is `AgeFigure`'s own `watch` tone.
  stopped: 'font-[var(--font-weight-strong)]',
  week: 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]',
  days: 'font-[var(--font-weight-signature)] text-[color:var(--color-text-secondary)]',
  fresh: 'text-[color:var(--color-text-tertiary)]',
};

/** A document row's second line: its concept, then the domain. */
const conceptLineOf = (row: ForYouKeptRow | ForYouQuestionRow): string => [conceptNameOf(row), row.domain].filter(Boolean).join(' · ');

/** The row's one line, as the person reads what waits. */
export function useRowTitle(): (row: ForYouRow) => string {
  const t = useTranslations('forYou');
  const tImprove = useTranslations('harnessImprove');
  return (row) => {
    switch (row.kind) {
      case 'ask':
        if (row.card && !row.card.isWhole) return t('ask.changes', { agent: row.agent, count: row.card.changes });
        if (row.card && row.card.files.length > 1) return t('ask.files', { agent: row.agent, count: row.card.files.length });
        return t(`ask.${row.action}`, { agent: row.agent, target: row.target ?? '' });
      case 'session':
        return t(`session.${row.state}`, { worktree: row.worktree });
      case 'kept':
        // The document's own words for what is to decide; without any, only what was read may be said.
        return row.note ?? row.questions[0]?.statement ?? t(row.document === null ? 'kept.unread' : 'kept.nothing');
      case 'question':
        return askedAndWhy(row.statement).asked;
      case 'cutOff':
        return cutOffWords(t, row.cutOff).title;
      case 'harness':
        return kindTitle(tImprove, row.proposal.kind);
    }
  };
}

/** The row's second line: an ask's target, a session's branch, a document's concept, a proposal's one fact. */
function useRowSub(): (row: ForYouRow) => { text: string; mono: boolean } | null {
  const t = useTranslations('forYou');
  const locale = useLocale();
  return (row) => {
    switch (row.kind) {
      case 'ask':
        return row.target ? { text: row.target, mono: row.action === 'execute' } : null;
      case 'session':
        return row.branch ? { text: row.branch, mono: true } : null;
      case 'kept':
      case 'question':
        return { text: conceptLineOf(row), mono: false };
      case 'cutOff':
        // Its own sentence names it already.
        return row.cutOff.on && !cutOffWords(t, row.cutOff).isOwn ? { text: row.cutOff.on, mono: true } : null;
      case 'harness':
        return { text: subLineOf(t, row.proposal, locale), mono: false };
    }
  };
}

export interface QueueGroup {
  id: keyof ForYouGroups;
  rows: readonly ForYouRow[];
  /** Rows the group holds beyond those drawn. */
  rest: number;
}

/**
 * One group of the queue. It stays mounted while empty, so its last row closes with its heading
 * and a first row opens both; the room under a group closes with it.
 */
export function QueueGroupSection({
  group,
  selectedKey,
  nowMs,
  markOf,
  answered = 0,
  toCheck = false,
  onSelect,
  onMore,
}: {
  group: QueueGroup;
  /** How far the person's answer to a question has come. */
  markOf: (row: ForYouQuestionRow) => RowMark | null;
  /** Rows of the group whose question its document no longer asks, or whose answer is being written. */
  answered?: number;
  /** One of them left its document with no answer Atlas could find. */
  toCheck?: boolean;
  selectedKey: string | null;
  nowMs: number;
  onSelect: (key: string) => void;
  onMore: () => void;
}) {
  const t = useTranslations('forYou');
  const locale = useLocale();
  const format = useFormatter();
  const label = { stopped: 'groupStopped', cutOff: 'groupCutOff', questions: 'groupQuestions', kept: 'groupKept', harness: 'groupHarness' } as const;
  const present = useRowPresence(group.rows, forYouRowKey);
  const waiting = group.rows.length + group.rest;
  const asked = waiting - answered;
  const allAnswered = waiting > 0 && asked === 0;
  // Rows from one day say their age once, on the group's line, over the age column.
  const shared = group.id === 'harness' ? sharedSince(group.rows, (ms) => format.dateTime(new Date(ms), { year: 'numeric', month: 'numeric', day: 'numeric' })) : null;
  const tail = group.id === 'stopped' ? t('groupAgeStopped') : shared !== null ? t('groupAgeAll', { age: waitAge(Math.max(0, nowMs - shared), locale) }) : null;
  if (waiting === 0 && present.length === 0) return <Folding closed />;
  return (
    <Folding closed={waiting === 0}>
      <section aria-labelledby={`for-you-group-${group.id}`} data-testid={`for-you-group-${group.id}`} className="flex min-w-0 flex-col pb-7">
        <h2 id={`for-you-group-${group.id}`} className="flex flex-wrap items-baseline justify-between gap-x-2 pr-8 pb-1.5 pl-3 text-label leading-label font-[var(--font-weight-signature)] text-[color:var(--color-text-tertiary)]">
          <span>
            {t(allAnswered ? QUESTION_GROUP[toCheck ? 'check' : 'answered'] : label[group.id])}
            {allAnswered ? null : <span className="ml-2 font-normal tabular-nums">{asked || present.length}</span>}
          </span>
          {tail ? (
            <span data-testid="for-you-group-age" className="font-normal">
              {tail}
            </span>
          ) : null}
        </h2>
        <ul className="flex min-w-0 flex-col">
          {present.map(({ key, row, phase }) => (
            <PresentRowItem key={key} phase={phase}>
              <QueueRow row={row} rowKey={key} selected={key === selectedKey && phase !== 'leave'} nowMs={nowMs} ageOnGroup={shared !== null} mark={row.kind === 'question' ? markOf(row) : null} onSelect={() => onSelect(key)} />
            </PresentRowItem>
          ))}
        </ul>
        {group.rest > 0 ? (
          <div className="px-3 pt-2">
            <Button variant="outline" size="sm" className="h-[var(--control-h-sm)]" data-testid={`for-you-more-${group.id}`} onClick={onMore}>
              {t('more', { count: Math.min(group.rest, GROUP_PAGE) })}
            </Button>
          </div>
        ) : null}
      </section>
    </Folding>
  );
}

const FOLD = 'grid transition-[grid-template-rows,opacity] duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none';

/** A block that opens and closes in height and opacity. */
function Folding({ closed, children }: { closed: boolean; children?: ReactNode }) {
  return (
    <div inert={closed || undefined} className={cn(FOLD, closed ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100')}>
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}

/**
 * A row that opens and closes in height and opacity once as it arrives or goes; it is simply there
 * otherwise. An arriving row opens from its `@starting-style`.
 */
function PresentRowItem({ phase, children }: { phase: RowPhase; children: ReactNode }) {
  const closed = phase === 'leave';
  return (
    <li
      data-row-phase={phase}
      inert={phase === 'leave' || undefined}
      className={cn(
        FOLD,
        closed ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100',
        phase === 'enter' && 'starting:grid-rows-[0fr] starting:opacity-0 duration-[var(--motion-settle)]',
      )}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </li>
  );
}

/** How far an answer has come, at the end of the row's second line, where it moves nothing. */
function AnswerMark({ mark }: { mark: RowMark }) {
  const t = useTranslations('forYou.mark');
  return (
    <span data-testid="for-you-mark" data-mark={mark} className={cn('ml-auto flex h-[1lh] flex-none items-center gap-[5px] font-[var(--font-weight-signature)]', mark === 'written' ? 'text-[color:var(--color-status-success)]' : 'text-[color:var(--color-text-secondary)]')}>
      {mark === 'writing' ? <WorkGlyph phase="running" size={10} inControl /> : mark === 'written' ? <DrawnCheck size={12} drawn={false} /> : null}
      {t(mark)}
    </span>
  );
}

function QueueRow({ row, rowKey, selected, nowMs, ageOnGroup, mark, onSelect }: { row: ForYouRow; rowKey: string; selected: boolean; nowMs: number; ageOnGroup: boolean; mark: RowMark | null; onSelect: () => void }) {
  const t = useTranslations('forYou');
  const locale = useLocale();
  const title = useRowTitle()(row);
  const sub = useRowSub()(row);
  const since = forYouWaitingSince(row);
  const waited = since === null ? null : Math.max(0, nowMs - since);
  const weight = waitWeight(row, waited);
  // What a document says can run long, and carries no age.
  const isDocument = row.kind === 'question' || row.kind === 'kept';
  // A session's age counts from when Atlas first saw it waiting: "over" that. No agent has an age in its first minute.
  const age = waited === null || !weight || (weight === 'stopped' && waited < 60_000) ? null : (
    <AgeFigure
      minutes={waited / 60_000}
      label={waitAge(waited, locale)}
      tone={weight === 'stopped' ? 'watch' : 'quiet'}
      className={cn('text-body-lg leading-body-lg', AGE_INK[weight])}
    />
  );
  return (
    <RowButton
      data-testid="for-you-row"
      data-row-key={rowKey}
      data-row-kind={row.kind}
      data-wait-weight={weight ?? undefined}
      aria-current={selected ? 'true' : undefined}
      active={selected}
      hoverSurface="lift"
      onClick={onSelect}
      onFocus={onSelect}
      // The open row is the sheet's own surface running left into the queue, so it has no right edge.
      className={cn('grid items-start gap-x-3 rounded-l-card rounded-r-none py-2.5 pr-8 pl-3', isDocument ? 'grid-cols-[1.25rem_minmax(0,1fr)]' : 'grid-cols-[1.25rem_minmax(0,1fr)_auto]', selected && 'bg-[color:var(--color-elevated)]')}
    >
      <span className="mt-px grid size-5 place-items-center"><RowGlyph kind={row.kind} /></span>
      <span className="flex min-w-0 flex-col">
        <span data-row-title title={isDocument ? title : undefined} className={cn(isDocument && 'line-clamp-3', 'break-keep [overflow-wrap:anywhere] text-body-lg leading-body-lg', TITLE_INK[weight ?? 'none'], selected && 'text-[color:var(--color-text-primary)]')}>{title}</span>
        {sub ? (
          <span className={cn('mt-1 flex items-start gap-2 text-label leading-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]', sub.mono ? 'font-mono' : 'tabular-nums')}>
            <span className="min-w-0">{sub.text}</span>
            {mark ? <AnswerMark mark={mark} /> : null}
          </span>
        ) : null}
      </span>
      {age && !ageOnGroup ? (
        <span data-testid="for-you-age" className="text-right text-label leading-label whitespace-pre text-[color:var(--color-text-tertiary)]">
          {row.kind === 'session' ? <AroundAge sentence={t('ageAtLeast', { age: AGE_SLOT })}>{age}</AroundAge> : age}
        </span>
      ) : isDocument ? null : (
        <span />
      )}
    </RowButton>
  );
}
