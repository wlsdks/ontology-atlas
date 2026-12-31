import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { WorkGlyph } from '@/shared/motion/status-glyphs/WorkGlyph';
import { Button, RowButton } from '@/shared/ui';
import { AgeFigure } from '@/shared/ui/measure';

import { askedAndWhy } from '../model/asked-and-why';
import { autoPullAsk, conceptNameOf, forYouRowKey, forYouWaitingSince, waitAge, waitWeight, type ForYouGroups, type ForYouKeptRow, type ForYouQuestionRow, type ForYouRow } from '../model/for-you-row';
import { cutOffWords } from './cut-off-text';
import type { RowMark } from '../model/answer-turn';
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

/** A row of the list: its mark, what it says, and at the right its age or its day. */
export const QUEUE_ROW = 'grid w-full grid-cols-[1rem_minmax(0,1fr)_auto] items-start gap-x-2.5 rounded-card px-3 py-2.5 text-left';

/** A group's name with how many it holds. */
export function GroupHeading({ id, count, children }: { id: string; count: number | null; children: ReactNode }) {
  return (
    <h2 id={id} className="flex h-8 items-center gap-2 px-3 text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
      <span className="min-w-0 truncate">{children}</span>
      {count === null ? null : <span className="flex-none font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{count}</span>}
    </h2>
  );
}

/** What a kept document leaves to decide, in its own words; without any, only what was read may be said. */
export function useKeptAsk(): (row: ForYouKeptRow) => string {
  const t = useTranslations('forYou');
  return (row) => row.note ?? row.questions[0]?.statement ?? t(row.document === null ? 'kept.unread' : 'kept.nothing');
}

/** The row's first line: the document, the worktree or the act it is about. */
export function useRowTitle(): (row: ForYouRow) => string {
  const t = useTranslations('forYou');
  return (row) => {
    switch (row.kind) {
      case 'ask':
        if (row.card && !row.card.isWhole) return t('ask.changes', { agent: row.agent, count: row.card.changes });
        if (row.card && row.card.files.length > 1) return t('ask.files', { agent: row.agent, count: row.card.files.length });
        return t(`ask.${row.action}`, { agent: row.agent, target: row.target ?? '' });
      case 'session':
        return row.task?.name ?? row.worktree;
      case 'kept':
      case 'question':
        return conceptNameOf(row);
      case 'cutOff':
        return cutOffWords(t, row.cutOff).title;
      case 'autoPull':
        return t(`autoPull.${autoPullAsk(row.need)}`, { branch: row.need.branch });
    }
  };
}

/** The row's second line: a document's question, what a session waits for, an ask's target. */
function useRowSub(): (row: ForYouRow) => { text: string; mono: boolean } | null {
  const t = useTranslations('forYou');
  const keptAsk = useKeptAsk();
  return (row) => {
    switch (row.kind) {
      case 'ask':
        return row.target ? { text: row.target, mono: row.action === 'execute' } : null;
      case 'session':
        return { text: [row.project, t(`session.row.${row.state}`)].filter(Boolean).join(' · '), mono: false };
      case 'kept':
        return { text: askedAndWhy(keptAsk(row)).asked, mono: false };
      case 'question':
        return { text: askedAndWhy(row.statement).asked, mono: false };
      case 'cutOff':
        // Its own sentence names it already.
        return row.cutOff.on && !cutOffWords(t, row.cutOff).isOwn ? { text: row.cutOff.on, mono: true } : null;
      case 'autoPull':
        return null;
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
  markOf: (row: ForYouQuestionRow | ForYouKeptRow) => RowMark | null;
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
  const label = { stopped: 'groupStopped', cutOff: 'groupCutOff', autoPull: 'groupAutoPull', questions: 'groupQuestions', kept: 'groupKept' } as const;
  const present = useRowPresence(group.rows, forYouRowKey);
  const waiting = group.rows.length + group.rest;
  const asked = waiting - answered;
  const allAnswered = waiting > 0 && asked === 0;
  if (waiting === 0 && present.length === 0) return <Folding closed />;
  return (
    <Folding closed={waiting === 0}>
      <section aria-labelledby={`for-you-group-${group.id}`} data-testid={`for-you-group-${group.id}`} className="flex min-w-0 flex-col pb-5">
        <GroupHeading id={`for-you-group-${group.id}`} count={allAnswered ? null : asked || present.length}>
          {t(allAnswered && toCheck ? 'groupCheck' : label[group.id])}
        </GroupHeading>
        <ul className="flex min-w-0 flex-col">
          {present.map(({ key, row, phase }) => (
            <PresentRowItem key={key} phase={phase}>
              <QueueRow row={row} rowKey={key} selected={key === selectedKey && phase !== 'leave'} nowMs={nowMs} mark={row.kind === 'question' || row.kind === 'kept' ? markOf(row) : null} onSelect={() => onSelect(key)} />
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
function AnswerMark({ mark }: { mark: Exclude<RowMark, 'written'> }) {
  const t = useTranslations('forYou.mark');
  return (
    <span data-testid="for-you-mark" data-mark={mark} className="ml-auto flex h-[1lh] flex-none items-center gap-[5px] font-[var(--font-weight-signature)] text-[color:var(--color-text-secondary)]">
      {mark === 'writing' ? <WorkGlyph phase="running" size={10} inControl /> : null}
      {t(mark)}
    </span>
  );
}

function QueueRow({ row, rowKey, selected, nowMs, mark, onSelect }: { row: ForYouRow; rowKey: string; selected: boolean; nowMs: number; mark: RowMark | null; onSelect: () => void }) {
  const t = useTranslations('forYou');
  const locale = useLocale();
  const title = useRowTitle()(row);
  const sub = useRowSub()(row);
  const since = forYouWaitingSince(row);
  const waited = since === null ? null : Math.max(0, nowMs - since);
  const weight = waitWeight(row, waited);
  // What a document says can run long, and carries no age.
  const isDocument = row.kind === 'question' || row.kind === 'kept';
  const isNamed = isDocument || row.kind === 'session';
  // A session's age counts from when Atlas first saw it waiting: "over" that. No agent has an age in its first minute.
  const age = waited === null || !weight || (weight === 'stopped' && waited < 60_000) ? null : (
    <AgeFigure
      minutes={waited / 60_000}
      label={waitAge(waited, locale)}
      tone={weight === 'stopped' ? 'watch' : 'quiet'}
      className="text-body leading-body-lg"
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
      className={cn(QUEUE_ROW, 'mb-0.5', selected && 'bg-[color:var(--color-raised)]')}
    >
      <span className="mt-[3px] grid size-4 place-items-center"><RowGlyph kind={row.kind} isAnswered={mark === 'written'} /></span>
      <span className="flex min-w-0 flex-col">
        <span data-row-title title={isNamed ? title : undefined} className={cn(isNamed && 'truncate', 'break-keep [overflow-wrap:anywhere] text-body-lg leading-body-lg font-[var(--font-weight-signature)]', selected ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>{title}</span>
        {mark === 'written' ? (
          <span data-testid="for-you-mark" data-mark={mark} className="mt-0.5 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('turn.written')}</span>
        ) : sub ? (
          <span className={cn('mt-0.5 flex items-start gap-2 leading-body text-[color:var(--color-text-tertiary)]', sub.mono ? 'font-mono text-label' : 'text-body tabular-nums')}>
            <span title={sub.text} className={cn('min-w-0 [overflow-wrap:anywhere]', isDocument ? 'line-clamp-2 break-keep' : 'truncate')}>{sub.text}</span>
            {mark ? <AnswerMark mark={mark} /> : null}
          </span>
        ) : null}
      </span>
      {age ? (
        <span data-testid="for-you-age" className="text-right text-body leading-body-lg whitespace-pre text-[color:var(--color-text-tertiary)]">
          {row.kind === 'session' ? <AroundAge sentence={t('ageAtLeast', { age: AGE_SLOT })}>{age}</AroundAge> : age}
        </span>
      ) : null}
    </RowButton>
  );
}
