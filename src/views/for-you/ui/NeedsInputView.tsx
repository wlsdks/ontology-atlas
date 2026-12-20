import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import type { HarnessImproveProposal } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { Button, controlClass, FeatureStage, PageHeaderBar, RowButton, WaitStage } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { PAGE_FRAME, PAGE_LEDE, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';

import { conceptNameOf, forYouGroups, forYouHead, forYouRowKey, waitAge, forYouWaitingSince, type ForYouGroups, type ForYouKeptRow, type ForYouQuestionRow, type ForYouRow } from '../model/for-you-row';
import type { ForYouSourceReads, SourceRead } from '../model/use-for-you-sources';
import { useRowPresence, type RowPhase } from './row-presence';

/** Each group draws this many rows, and this many more at each press. */
export const GROUP_PAGE = 40;
/** Evidence lines drawn in a detail; the rest are counted. */
const EVIDENCE_SHOWN = 5;
/** The screen that shows why each source could not be read. */
const NOT_READ_DOOR = {
  sessions: DESTINATION_ADDRESS.workStatus,
  harness: DESTINATION_ADDRESS.architecture,
  vault: DESTINATION_ADDRESS.unverified,
} as const satisfies Record<'sessions' | 'harness' | 'vault', AppAddress>;

/** From this width of the page the detail stands beside the list; below it opens under its row. */
const SIDE_DETAIL_MIN_PX = 1100;

export type ForYouState = 'no-folder' | 'reading' | 'ready';

export interface ForYouViewProps {
  state: ForYouState;
  reads: ForYouSourceReads;
  nowMs: number;
  /** The folder's name while it opens. */
  folderName?: string | null;
  /** Opens where the row is decided. */
  onOpen: (row: ForYouRow) => void;
  /** The key to select first, as the page last left it; the first row when it is gone. */
  initialKey?: { key: string; index: number } | null;
  onSelect?: (selected: { key: string; index: number }) => void;
  /** The open-a-folder action of the no-folder stage. */
  openFolder?: ReactNode;
}

const rowsOf = <T,>(read: SourceRead<T>): readonly T[] => (read.status === 'ready' ? read.rows : []);

/** The groups the page draws from the reads, each source in its order. */
export function groupsOfReads(reads: ForYouSourceReads): ForYouGroups {
  const vault = rowsOf(reads.vault);
  return forYouGroups({
    asks: reads.asks,
    sessions: rowsOf(reads.sessions),
    kept: vault.flatMap((row) => (row.kind === 'kept' ? [row] : [])),
    questions: vault.flatMap((row) => (row.kind === 'question' ? [row] : [])),
    proposals: rowsOf(reads.harness),
  });
}

/** Whether the element is at least `minPx` wide, measured as it resizes. */
function useWiderThan(minPx: number): [(element: HTMLElement | null) => void, boolean] {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [wide, setWide] = useState(false);
  // Measured as the element arrives, so the first paint already stands in its place.
  const measure = useCallback(
    (next: HTMLElement | null) => {
      setElement(next);
      if (next) setWide(next.getBoundingClientRect().width >= minPx);
    },
    [minPx],
  );
  useLayoutEffect(() => {
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => setWide((entry?.contentRect.width ?? 0) >= minPx));
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, minPx]);
  return [measure, wide];
}

export function ForYouView({ state, reads, nowMs, folderName, onOpen, initialKey = null, onSelect, openFolder }: ForYouViewProps) {
  const t = useTranslations('forYou');
  const tSwitch = useTranslations('vaultSwitch');
  const locale = useLocale();
  const groups = useMemo(() => groupsOfReads(reads), [reads]);
  const head = forYouHead(groups, nowMs);
  const notRead = (['sessions', 'harness', 'vault'] as const).filter((source) => reads[source].status === 'failed');
  const calm = head.count === 0;
  // A source that could not be read may hold rows, so its line stands alone instead of the calm sentence.

  return (
    <div className="atlas-scroll-quiet relative flex min-h-0 flex-1 overflow-y-auto bg-[color:var(--color-canvas)]">
      <main
        id="main"
        tabIndex={-1}
        data-testid="for-you"
        data-for-you-state={state === 'ready' ? (calm ? 'calm' : 'rows') : state}
        className="flex min-h-full min-w-0 flex-1 flex-col self-start text-[color:var(--color-text-primary)]"
      >
        <PageHeaderBar
          frame="page"
          title={t('title')}
          meta={state === 'ready' && !calm ? (
            <span data-testid="for-you-head" className="text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">
              {/* Document rows carry no start time: with only those waiting the count stands alone. */}
              {head.longestMs !== null ? t('head', { count: head.count, age: waitAge(head.longestMs, locale) }) : t('headCount', { count: head.count })}
            </span>
          ) : null}
        />
        <div className={cn(PAGE_FRAME, state !== 'ready' && PAGE_STAGE_FILL)}>
          {state === 'reading' ? (
            <WaitStage
              mark="reading"
              delayed
              data-testid="for-you-loading"
              className={PAGE_WAIT_LIFT}
              title={folderName ? tSwitch('openingNamed', { name: folderName }) : tSwitch('openingUnnamed')}
            />
          ) : state === 'no-folder' ? (
            <FeatureStage
              data-testid="for-you-no-folder"
              art={() => (
                <div className="flex aspect-[2/1] items-center justify-center text-[color:var(--color-text-tertiary)]">
                  <AtlasIcon name="today" className="size-24" />
                </div>
              )}
              title={t('noFolder')}
              action={openFolder}
            />
          ) : (
            <div className="flex min-w-0 flex-col gap-6 pb-10">
              <p className={cn('max-w-prose', PAGE_LEDE)}>{t('lede')}</p>
              {notRead.length ? (
                <ul data-testid="for-you-not-read" className="flex flex-col gap-1">
                  {notRead.map((source) => (
                    <li key={source} data-source={source} className="text-body leading-body break-keep text-[color:var(--color-text-secondary)]">
                      {t.rich(`notRead.${source}`, {
                        place: t(`notReadPlace.${source}`),
                        link: (chunks) => (
                          <Link {...NOT_READ_DOOR[source]} data-testid="for-you-not-read-door" className={controlClass({ shape: 'link', size: 'lg', tone: 'accent', hoverInk: 'strong' })}>
                            {chunks}
                          </Link>
                        ),
                      })}
                    </li>
                  ))}
                </ul>
              ) : null}
              {calm && notRead.length > 0 ? null : calm ? (
                <p data-testid="for-you-calm" className="max-w-prose text-body-lg leading-body-lg break-keep text-[color:var(--color-text-secondary)]">
                  {t('calm')}
                </p>
              ) : (
                <ForYouWork groups={groups} nowMs={nowMs} onOpen={onOpen} initialKey={initialKey} onSelect={onSelect} />
              )}
              <p data-testid="for-you-privacy" className="text-label leading-label text-[color:var(--color-text-quaternary)]">
                {t('privacy')}
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

interface WorkProps {
  groups: ForYouGroups;
  nowMs: number;
  onOpen: (row: ForYouRow) => void;
  initialKey: { key: string; index: number } | null;
  onSelect?: (selected: { key: string; index: number }) => void;
}

/** The two groups and the selected row's detail, beside the list or under the row by the page's width. */
function ForYouWork({ groups, nowMs, onOpen, initialKey, onSelect }: WorkProps) {
  const t = useTranslations('forYou');
  const [measure, wide] = useWiderThan(SIDE_DETAIL_MIN_PX);
  const [shown, setShown] = useState({ stopped: GROUP_PAGE, decisions: GROUP_PAGE });
  const drawn = useMemo(
    () => ({ stopped: groups.stopped.slice(0, shown.stopped), decisions: groups.decisions.slice(0, shown.decisions) }),
    [groups, shown],
  );
  const order = useMemo(() => [...drawn.stopped, ...drawn.decisions], [drawn]);
  const keys = useMemo(() => order.map(forYouRowKey), [order]);
  const [selected, setSelected] = useState<{ key: string; index: number } | null>(initialKey);
  // A selection whose row went moves to the row now at its place, so the next row is selected.
  const selectedIndex = selected === null ? 0 : keys.indexOf(selected.key) >= 0 ? keys.indexOf(selected.key) : Math.min(selected.index, keys.length - 1);
  const selectedKey = keys[selectedIndex] ?? null;
  const selectedRow = order[selectedIndex] ?? null;
  useEffect(() => {
    if (selectedKey !== null) onSelect?.({ key: selectedKey, index: selectedIndex });
  }, [onSelect, selectedKey, selectedIndex]);
  const listRef = useRef<HTMLDivElement>(null);
  const focusOnSelect = useRef(false);
  useEffect(() => {
    if (!focusOnSelect.current || selectedKey === null) return;
    focusOnSelect.current = false;
    listRef.current?.querySelector<HTMLElement>(`[data-row-key="${CSS.escape(selectedKey)}"]`)?.focus();
  }, [selectedKey]);

  const select = (key: string) => setSelected({ key, index: keys.indexOf(key) });
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const next = Math.max(0, Math.min(keys.length - 1, selectedIndex + (event.key === 'ArrowDown' ? 1 : -1)));
    focusOnSelect.current = true;
    setSelected({ key: keys[next]!, index: next });
  };

  // Under its row the row already names it, so the detail starts with what the source holds.
  const detail = selectedRow ? <ForYouDetail row={selectedRow} titled={wide} onOpen={onOpen} /> : null;
  const group = (id: 'stopped' | 'decisions') => {
    const rows = drawn[id];
    const rest = groups[id].length - rows.length;
    if (groups[id].length === 0) return null;
    return (
      <section key={id} aria-labelledby={`for-you-group-${id}`} data-testid={`for-you-group-${id}`} className="flex min-w-0 flex-col gap-1">
        <h2 id={`for-you-group-${id}`} className="pb-1 text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {t(id === 'stopped' ? 'groupStopped' : 'groupDecisions')}
        </h2>
        <GroupRows
          rows={rows}
          selectedKey={selectedKey}
          nowMs={nowMs}
          onSelect={select}
          onOpen={onOpen}
          detailUnder={wide ? null : detail}
        />
        {rest > 0 ? (
          <div className="pt-1">
            <Button variant="ghost" size="sm" data-testid={`for-you-more-${id}`} onClick={() => setShown((was) => ({ ...was, [id]: was[id] + GROUP_PAGE }))}>
              {t('more', { count: Math.min(GROUP_PAGE, rest) })}
            </Button>
          </div>
        ) : null}
      </section>
    );
  };

  return (
    <div
      ref={measure}
      data-testid="for-you-work"
      data-detail-place={wide ? 'side' : 'under'}
      // Beside the list the detail takes the rest of the page up to a cap, so a wide window leaves no
      // empty half; under its row it keeps the list's reading measure.
      className={cn('grid min-w-0 gap-8', wide && 'grid-cols-[minmax(0,30rem)_minmax(0,52rem)]')}
    >
      {/* Up and Down walk every row across both groups; each row stays its own button for Tab. Under
          1100px the detail opens under its row, so the list keeps a reading measure. */}
      <div ref={listRef} onKeyDown={onKeyDown} className={cn('flex min-w-0 flex-col gap-8', wide ? 'border-r border-[color:var(--color-border-soft)] pr-5' : 'max-w-prose')}>
        {group('stopped')}
        {group('decisions')}
      </div>
      {wide && detail ? <div className="min-w-0">{detail}</div> : null}
    </div>
  );
}

function GroupRows({
  rows,
  selectedKey,
  nowMs,
  onSelect,
  onOpen,
  detailUnder,
}: {
  rows: readonly ForYouRow[];
  selectedKey: string | null;
  nowMs: number;
  onSelect: (key: string) => void;
  onOpen: (row: ForYouRow) => void;
  detailUnder: ReactNode;
}) {
  const present = useRowPresence(rows, forYouRowKey);
  return (
    <ul className="flex min-w-0 flex-col">
      {present.map(({ key, row, phase }) => (
        <PresentRowItem key={key} phase={phase}>
          <ForYouRowButton
            row={row}
            rowKey={key}
            selected={key === selectedKey && phase !== 'leave'}
            nowMs={nowMs}
            onSelect={() => onSelect(key)}
            onOpen={() => onOpen(row)}
          />
          {key === selectedKey && phase !== 'leave' && detailUnder ? <div className="px-2 pt-2 pb-4">{detailUnder}</div> : null}
        </PresentRowItem>
      ))}
    </ul>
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
        'grid transition-[grid-template-rows,opacity] duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none',
        closed ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100',
        phase === 'enter' && 'starting:grid-rows-[0fr] starting:opacity-0',
      )}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </li>
  );
}

/** A document row's second line: the concept a question belongs to, then its domain; a kept row names its concept already. */
export function conceptLineOf(row: ForYouKeptRow | ForYouQuestionRow): string | null {
  const parts = row.kind === 'question' ? [conceptNameOf(row), row.domain] : [row.domain];
  const line = parts.filter((part): part is string => Boolean(part)).join(' · ');
  return line || null;
}

/** The row's one line, as the person reads what waits. */
export function useRowTitle(): (row: ForYouRow) => string {
  const t = useTranslations('forYou');
  return (row) => {
    switch (row.kind) {
      case 'ask':
        return t(`ask.${row.action}`, { agent: row.agent, target: row.target ?? '' });
      case 'session':
        return t(`session.${row.state}`, { worktree: row.worktree });
      case 'kept':
        return t('kept.title', { concept: conceptNameOf(row) });
      case 'question':
        return row.statement;
      case 'harness':
        return t('harness.title');
    }
  };
}

function ForYouRowButton({
  row,
  rowKey,
  selected,
  nowMs,
  onSelect,
  onOpen,
}: {
  row: ForYouRow;
  rowKey: string;
  selected: boolean;
  nowMs: number;
  onSelect: () => void;
  onOpen: () => void;
}) {
  const t = useTranslations('forYou');
  const locale = useLocale();
  const title = useRowTitle()(row);
  const since = forYouWaitingSince(row);
  const aside = since !== null ? t('waited', { age: waitAge(Math.max(0, nowMs - since), locale) }) : row.kind === 'question' || row.kind === 'kept' ? conceptLineOf(row) : null;
  return (
    <RowButton
      data-testid="for-you-row"
      data-row-key={rowKey}
      data-row-kind={row.kind}
      aria-current={selected ? 'true' : undefined}
      active={selected}
      hoverSurface="lift"
      onClick={onSelect}
      onFocus={onSelect}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || isImeComposing(event)) return;
        event.preventDefault();
        onOpen();
      }}
      className="w-full flex-col items-start gap-0.5 px-2 py-2 text-left"
    >
      <span className={cn('line-clamp-2 break-keep text-body leading-body', selected ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>
        {title}
      </span>
      {aside ? <span className="truncate text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{aside}</span> : null}
    </RowButton>
  );
}

/** What is asked, the recommendation the source holds, its evidence and the one action. */
function ForYouDetail({ row, titled, onOpen }: { row: ForYouRow; titled: boolean; onOpen: (row: ForYouRow) => void }) {
  const t = useTranslations('forYou');
  const tImprove = useTranslations('harnessImprove');
  const title = useRowTitle()(row);
  const { advice, evidence, action } = detailOf(row, t, tImprove);
  const shown = evidence.slice(0, EVIDENCE_SHOWN);
  const rest = evidence.length - shown.length;
  return (
    <section data-testid="for-you-detail" data-row-kind={row.kind} aria-label={title} className="flex min-w-0 flex-col gap-3">
      {titled ? <h3 className="text-body-lg leading-body-lg font-[var(--font-weight-strong)] break-keep text-[color:var(--color-text-primary)]">{title}</h3> : null}
      {advice ? <p data-testid="for-you-advice" className={cn(!titled && 'max-w-prose', 'text-body leading-body break-keep text-[color:var(--color-text-secondary)]')}>{advice}</p> : null}
      {shown.length ? (
        <ul data-testid="for-you-evidence" className="flex min-w-0 flex-col gap-1">
          {shown.map((line, index) => (
            <li key={index} className={cn(!titled && 'max-w-prose', 'break-keep text-body leading-body text-[color:var(--color-text-tertiary)]')}>{line}</li>
          ))}
          {rest > 0 ? <li className="text-label leading-label tabular-nums text-[color:var(--color-text-quaternary)]">+{rest}</li> : null}
        </ul>
      ) : null}
      <div className="pt-1">
        <Button variant="primary" size="sm" data-testid="for-you-action" onClick={() => onOpen(row)}>
          {t(`action.${action}`)}
        </Button>
      </div>
    </section>
  );
}

type Translate = ReturnType<typeof useTranslations<'forYou'>>;
type TranslateImprove = ReturnType<typeof useTranslations<'harnessImprove'>>;

/** The action each kind of row opens with. */
export const ROW_ACTION = { ask: 'conversation', session: 'workshop', kept: 'document', question: 'unknowns', harness: 'improve' } as const;

function detailOf(
  row: ForYouRow,
  t: Translate,
  tImprove: TranslateImprove,
): { advice: string | null; evidence: string[]; action: (typeof ROW_ACTION)[ForYouRow['kind']] } {
  switch (row.kind) {
    case 'ask':
      return { advice: row.target, evidence: row.request ? [t('ask.evidence', { request: row.request })] : [], action: ROW_ACTION.ask };
    case 'session':
      return { advice: t('session.unread'), evidence: [], action: ROW_ACTION.session };
    case 'kept':
      return { advice: row.note ? t('kept.note', { note: row.note }) : t('kept.noNote'), evidence: [...row.questions], action: ROW_ACTION.kept };
    case 'question':
      return { advice: t('question.noAdvice'), evidence: [conceptLineOf(row) ?? conceptNameOf(row)], action: ROW_ACTION.question };
    case 'harness':
      return { advice: harnessAdvice(row.proposal, tImprove), evidence: harnessEvidence(row.proposal, tImprove), action: ROW_ACTION.harness };
  }
}

/** Improve's own name for the proposal's kind. */
function harnessAdvice(proposal: HarnessImproveProposal, tImprove: TranslateImprove): string | null {
  const key = `kinds.${proposal.kind}.title` as const;
  return tImprove.has(key) ? tImprove(key) : null;
}

/** Improve's own name for the figure the proposal is measured by, where the kind has one. */
function harnessEvidence(proposal: HarnessImproveProposal, tImprove: TranslateImprove): string[] {
  const key = `figures.${proposal.kind}.name` as const;
  return tImprove.has(key) ? [tImprove(key)] : [];
}
