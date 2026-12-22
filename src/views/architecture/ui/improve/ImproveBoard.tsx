import { useId, type ReactNode } from 'react';
import { useFormatter, useLocale } from 'use-intl';

import type { HarnessImproveProposal } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { RowButton } from '@/shared/ui';
import { RangeMark, ShareBar, shareFraction } from '@/shared/ui/measure';
import { moveInPane } from '@/widgets/harness-setup';

import { formatCount, formatFigure, formatMinutes, formatShare, formatTokens } from '../../lib/improve-format';
import { axisLabels, RAISE_BAR, type Board, type BoardGroup, type BoardRow } from './improve-board';
import { keptScale, KeptWatching, VerdictChip } from './ImproveKeptDetail';
import { kindTitle, shortDate, type ImproveT } from './improve-text';

/**
 * Rank, what it is, the bar, the figure. The name keeps 16rem before the bar grows from 120px to
 * 280px, so the scale reads the same in every row. A board with less room than that (the smallest
 * window, or larger text) drops the bar, and the heading's axis with it, under the name and figure.
 */
const ROW_GRID = cn(
  'grid w-full grid-cols-[1.5rem_minmax(0,1fr)_7rem] items-center gap-x-4',
  '[&>*:nth-last-child(2)]:order-last [&>*:nth-last-child(2)]:col-span-2 [&>*:nth-last-child(2)]:col-start-2 [&>*:nth-last-child(2):not(:empty)]:mt-2',
  '@min-[40rem]/board:grid-cols-[1.5rem_minmax(16rem,1fr)_minmax(7.5rem,17.5rem)_7rem]',
  '@min-[40rem]/board:[&>*:nth-last-child(2)]:order-none @min-[40rem]/board:[&>*:nth-last-child(2)]:col-auto @min-[40rem]/board:[&>*:nth-last-child(2):not(:empty)]:mt-0',
);
const ROW_LINE = 'border-b border-[color:var(--color-border-soft)]';
const DASH = '—';

/** The board's selection: a proposal by kind or a kept change by its id. */
export type BoardKey = `proposal:${string}` | `kept:${string}`;

export function rowKey(row: BoardRow): BoardKey | null {
  if (row.group === 'proposals') return `proposal:${row.kind}`;
  if (row.group === 'kept') return `kept:${row.kept.keepId}`;
  return null;
}

/** The first problem fact, and a second one dropped first at narrow widths. */
function subSegments(proposal: HarnessImproveProposal, t: ImproveT, locale: string): [string, string] {
  const args = proposal.problem;
  const count = args.count ?? 0;
  const sessions = args.sessions ?? 0;
  const minutes = formatMinutes(args.minutes ?? 0, locale);
  switch (proposal.kind) {
    case 'wideSubagent':
      return [t('sub.wideSubagent.first', { count }), t('sub.wideSubagent.second', { calls: formatCount(args.calls ?? 0, locale) })];
    case 'longCall':
      return [t('sub.longCall.first', { count }), t('sub.longCall.second', { minutes })];
    case 'overlap':
      return [t('sub.overlap.first', { sessions }), t('sub.overlap.second', { peak: formatCount(args.peak ?? 0, locale) })];
    case 'longSession':
      return [t('sub.longSession.first', { count, total: args.total ?? 0 }), t('sub.longSession.second', { context: formatTokens(args.contextTokens ?? 0, locale) })];
    case 'bigOutput':
      return [t('sub.bigOutput.first', { count }), t('sub.bigOutput.second', { sessions })];
    case 'waitTurns':
      return [t('sub.waitTurns.first', { turns: args.turns ?? 0 }), t('sub.waitTurns.second', { sessions })];
    case 'repeatCommand':
      return [t('sub.repeatCommand.first', { sessions }), t('sub.repeatCommand.second', { minutes })];
  }
}

/** A sub-line of `·`-separated facts: the trailing ones drop at narrow widths, none is cut mid-word. */
function SubLine({ segments, className }: { segments: readonly string[]; className?: string }) {
  return (
    <span className={cn('block text-label tabular-nums text-[color:var(--color-text-tertiary)]', className)}>
      {segments.map((segment, index) => (
        <span key={index} className={index === 0 ? undefined : 'hidden @min-[64rem]/harness:inline'}>
          {index === 0 ? null : ' · '}
          {segment}
        </span>
      ))}
    </span>
  );
}

function Figure({ value, unit, strong }: { value: string; unit?: string; strong: boolean }) {
  return (
    <span className="flex min-w-0 flex-col items-end text-right">
      <span
        className={cn(
          'whitespace-nowrap text-body-lg font-[var(--font-weight-emphasis)] tabular-nums',
          strong ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]',
        )}
      >
        {value}
      </span>
      {unit ? <span className="whitespace-nowrap text-label tabular-nums text-[color:var(--color-text-tertiary)]">{unit}</span> : null}
    </span>
  );
}

function Title({ text, selected }: { text: string; selected: boolean }) {
  return (
    <span className={cn('block break-keep text-body-lg [overflow-wrap:anywhere]', selected ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>
      {text}
    </span>
  );
}

/** The heading's axis: the 2% bar at its tick, the quarter and half from 1200px, the scale's end below it. */
function Axis({ scaleMax, t }: { scaleMax: number; t: ImproveT }) {
  const locale = useLocale();
  const labels = axisLabels(scaleMax);
  const marks = labels.filter((label) => !label.bar);
  const end = marks.length === 1 && marks[0]!.at === scaleMax;
  return (
    <span aria-hidden className="relative block h-4 self-end text-caption tabular-nums text-[color:var(--color-text-tertiary)]">
      {labels.map((label) =>
        label.bar ? (
          <span key="bar" className="absolute whitespace-nowrap" style={{ left: `${shareFraction(label.at, scaleMax) * 100}%` }}>
            {t('board.axis.bar')}
          </span>
        ) : (
          <span
            key={label.at}
            // Under the name the scale ends at the row's edge, so its last mark ends there too.
            className={cn('absolute -translate-x-1/2 whitespace-nowrap', end && '@max-[40rem]/board:-translate-x-full', !end && 'hidden min-[1200px]:block')}
            style={{ left: `${shareFraction(label.at, scaleMax) * 100}%` }}
          >
            {formatShare(label.at, locale)}
          </span>
        ),
      )}
      {end ? null : <span className="absolute right-0 whitespace-nowrap min-[1200px]:hidden">{formatShare(scaleMax, locale)}</span>}
    </span>
  );
}

function GroupHeading({
  group,
  first,
  axis,
  scaleMax,
  headingId,
  t,
}: {
  group: BoardGroup;
  first: boolean;
  /** The first group whose rows are drawn on the share scale carries its labels. */
  axis: boolean;
  scaleMax: number;
  headingId: string;
  t: ImproveT;
}) {
  return (
    <div className={cn(ROW_GRID, 'border-b border-[color:var(--color-border-strong)] px-2.5 pb-2', first ? 'pt-0' : 'pt-8')}>
      <h3 id={headingId} className="col-span-2 flex min-w-0 items-baseline text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
        <span className="min-w-0 break-keep">{t(`board.group.${group.id}`)}</span>
        <span className="ml-2 tabular-nums text-[color:var(--color-text-tertiary)]">{group.rows.length}</span>
      </h3>
      {axis ? <Axis scaleMax={scaleMax} t={t} /> : <span />}
      {first ? <span className="self-end text-right text-label text-[color:var(--color-text-tertiary)]">{t('board.axis.window')}</span> : <span />}
    </div>
  );
}

function KeptLegend({ t }: { t: ImproveT }) {
  const [range, before, after] = t('board.legend.kept').split(' · ');
  return (
    <p data-testid="harness-improve-kept-legend" className="flex flex-wrap items-center gap-x-4 gap-y-1 px-2.5 pt-2 pb-1 text-label text-[color:var(--color-text-tertiary)]">
      <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-1.5 w-3 rounded-micro bg-[color:var(--color-text-quaternary)]" />{range}</span>
      <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-3 w-0.5 rounded-micro bg-[color:var(--color-text-secondary)]" />{before}</span>
      <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-full bg-[color:var(--color-text-secondary)]" />{after}</span>
    </p>
  );
}

function OptionRow({
  row,
  selected,
  tabbable,
  onSelect,
  children,
}: {
  row: BoardRow;
  selected: boolean;
  /** The one option Tab reaches: the selected one, or the first while none is. */
  tabbable: boolean;
  onSelect: (key: BoardKey) => void;
  children: ReactNode;
}) {
  const key = rowKey(row)!;
  return (
    <li role="none" className={ROW_LINE}>
      <RowButton
        role="option"
        aria-selected={selected}
        tabIndex={tabbable ? 0 : -1}
        size="lg"
        active={selected}
        hoverSurface="lift"
        data-option-key={key}
        data-kind={row.kind}
        data-testid={row.group === 'kept' ? 'harness-improve-kept-row' : 'harness-improve-proposal'}
        className={cn(ROW_GRID, 'h-auto py-3 text-left')}
        onClick={() => onSelect(key)}
      >
        {children}
      </RowButton>
    </li>
  );
}

function Rows({
  group,
  scaleMax,
  selected,
  tabbable,
  onSelect,
  t,
}: {
  group: BoardGroup;
  scaleMax: number;
  selected: BoardKey | null;
  tabbable: BoardKey | null;
  onSelect: (key: BoardKey) => void;
  t: ImproveT;
}) {
  const locale = useLocale();
  const format = useFormatter();
  const unitWord = (unit: 'tokens' | 'minutes') => (unit === 'tokens' ? t('unit.context') : t('unit.turnTime'));
  return group.rows.map((row) => {
    if (row.group === 'before') {
      return (
        <li key={row.kind} data-kind={row.kind} className={cn(ROW_LINE, ROW_GRID, 'px-2.5 py-3')}>
          <span />
          <span className="flex min-w-0 flex-col gap-0.5">
            <Title text={kindTitle(t, row.kind)} selected={false} />
            <SubLine segments={[t(`kinds.${row.kind}.trigger`)]} />
          </span>
          <ShareBar share={null} scaleMax={scaleMax} threshold={RAISE_BAR} tone="act" />
          <Figure value={DASH} unit={unitWord(row.unit)} strong={false} />
        </li>
      );
    }
    if (row.group === 'below') {
      return (
        <li key={row.kind} data-kind={row.kind} data-testid="harness-improve-below" className={cn(ROW_LINE, ROW_GRID, 'min-h-10 px-2.5 py-1.5')}>
          <span />
          <span className="min-w-0 break-keep text-body text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{kindTitle(t, row.kind)}</span>
          {row.share === null ? <span /> : <ShareBar share={row.share} scaleMax={scaleMax} threshold={RAISE_BAR} tone="quiet" />}
          <span className="text-right text-body tabular-nums text-[color:var(--color-text-secondary)]">{row.share === null ? '' : formatShare(row.share, locale)}</span>
        </li>
      );
    }
    const key = rowKey(row)!;
    const active = key === selected;
    if (row.group === 'kept') {
      const kept = row.kept;
      const before = kept.before === null ? DASH : formatFigure(kept.kind, kept.before, locale);
      const after = kept.after === null || kept.verdict === null ? '…' : formatFigure(kept.kind, kept.after, locale);
      return (
        <OptionRow key={key} row={row} selected={active} tabbable={key === tabbable} onSelect={onSelect}>
          <span />
          <span className="flex min-w-0 flex-col gap-1">
            <Title text={kindTitle(t, kept.kind)} selected={active} />
            {kept.verdict ? (
              <span className="flex min-w-0 items-center gap-2">
                <VerdictChip row={kept} t={t} />
                <SubLine
                  className="min-w-0"
                  segments={[t('kept.date', { date: shortDate(format, kept.atMs) }), t('kept.sessionsAfter', { count: kept.verdict.sessions })]}
                />
              </span>
            ) : (
              <KeptWatching row={kept} compact t={t} />
            )}
          </span>
          <RangeMark low={kept.verdict?.low ?? null} high={kept.verdict?.high ?? null} before={kept.before} after={kept.after} max={keptScale(kept)} verdict={kept.verdict?.kind ?? null} />
          <Figure value={t('since.beforeAfter', { before, after })} unit={t(`figures.${kept.kind}.unit`)} strong />
        </OptionRow>
      );
    }
    const proposal = row.proposal;
    return (
      <OptionRow key={key} row={row} selected={active} tabbable={key === tabbable} onSelect={onSelect}>
        <span className="self-start pt-0.5 text-body-lg tabular-nums text-[color:var(--color-text-tertiary)]">{row.rank}</span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <Title text={kindTitle(t, proposal.kind)} selected={active} />
          <SubLine segments={subSegments(proposal, t, locale)} />
        </span>
        <ShareBar share={proposal.cost.share} scaleMax={scaleMax} threshold={RAISE_BAR} tone="act" />
        <Figure
          value={formatShare(proposal.cost.share, locale)}
          unit={
            proposal.cost.tokens !== null
              ? t('figure.tokens', { unit: unitWord('tokens'), tokens: formatTokens(proposal.cost.tokens, locale) })
              : proposal.cost.minutes !== null
                ? t('figure.minutes', { unit: unitWord('minutes'), minutes: formatMinutes(proposal.cost.minutes, locale) })
                : unitWord(row.unit)
          }
          strong
        />
      </OptionRow>
    );
  });
}

/**
 * The seven-pattern board: one group per standing (to measure, proposals, kept, the rest), each
 * row a habit with its share of the week on one scale against the 2% bar. Proposals and kept
 * changes are options of one pane: a press, the arrow keys, Home and End select one for the detail.
 */
export function ImproveBoard({
  board,
  selected,
  onSelect,
  t,
}: {
  board: Board;
  selected: BoardKey | null;
  onSelect: (key: BoardKey) => void;
  t: ImproveT;
}) {
  const baseId = useId();
  const options = board.groups.flatMap((group) => group.rows.map(rowKey)).filter((key): key is BoardKey => key !== null);
  const tabbable = selected !== null && options.includes(selected) ? selected : (options[0] ?? null);
  const axisGroup = board.groups.find((group) => group.id !== 'kept');
  return (
    <div
      data-testid="harness-improve-board"
      className="@container/board flex flex-col"
      onKeyDown={(event) => moveInPane(event, (key) => onSelect(key as BoardKey))}
    >
      {board.groups.map((group, index) => {
        const headingId = `${baseId}-${group.id}`;
        const interactive = group.id === 'proposals' || group.id === 'kept';
        return (
          <section key={group.id} aria-labelledby={headingId} data-group={group.id} className="flex flex-col">
            <GroupHeading group={group} first={index === 0} axis={group === axisGroup} scaleMax={board.scaleMax} headingId={headingId} t={t} />
            {group.id === 'kept' ? <KeptLegend t={t} /> : null}
            {group.id === 'notProposed' ? (
              <p data-testid="harness-improve-not-proposed-reason" className="px-2.5 pt-2 pb-1 text-label text-[color:var(--color-text-tertiary)]">
                {t('board.legend.notProposed')}
              </p>
            ) : null}
            <ul role={interactive ? 'listbox' : undefined} aria-labelledby={headingId} className="flex flex-col">
              <Rows group={group} scaleMax={board.scaleMax} selected={selected} tabbable={tabbable} onSelect={onSelect} t={t} />
            </ul>
          </section>
        );
      })}
    </div>
  );
}
