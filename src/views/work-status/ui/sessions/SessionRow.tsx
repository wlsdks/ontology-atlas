import type { CSSProperties, ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { RunningSubagent } from '@/shared/lib/work-status/signals/running-board';
import type { WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';
import { Button } from '@/shared/ui';

import type { MonitorActions } from '../../model/monitor-view';
import { useAskQuestion } from '../ask/ask-words';
import { WaitCard } from '../ask/WaitCard';
import { BranchName } from '../BranchName';
import { SessionTile } from '../SessionTile';
import { shownSubagents, type ListForm, type ListRow, UNOWNED_COLOUR } from './list-layout';
import { sessionColour } from '../bar/session-colour';
import { RunningBar, StateWord, WaitWord } from './StateWord';
import { LiveStepLine } from './StepLine';
import { useAge } from './use-age';
import { useFrozen } from './use-frozen';

/** Past the row's text edge: the tile, its gap, and both sides of the row. */
const TEXT_INSET_PX = 58;
const SUBAGENT_TYPE_PX = 124;
/** What stands right of a step on its line: no CPU, or a count of subagents. */
const NOTE_PX = 100;
/** A lead whose last step ended this long ago, with subagents at work, is waiting for them. */
const WAITS_AFTER_MS = 60_000;

const LINE_CLASS = 'flex min-w-0 items-center gap-3';
const SELECT_CLASS =
  'block w-full rounded-panel text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
const NAME_CLASS = 'min-w-0 flex-1 truncate font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';

export interface RowForm {
  list: ListForm;
  /** Two lines a row, for more than five sessions. */
  dense: boolean;
  /** Air above and below, in px. */
  air: number;
  /** A two-line row's height. */
  denseHeight: string;
  /** Widths of one character of the code face, in px. */
  advance: { body: number; label: number };
}

export interface SessionRowProps {
  row: ListRow;
  form: RowForm;
  nowMs: number;
  held: boolean;
  open: boolean;
  /** The longest wait, drawn in full. */
  card: boolean;
  divider: boolean;
  activity: WorktreeActivity | null;
  actions: MonitorActions;
  /** A request's command takes every line it needs. */
  whole?: boolean;
  onSelect: () => void;
  onSeeCommits: () => void;
  /** Ends its turn; `null` for an agent Atlas does not run itself. */
  onStop: (() => void) | null;
  /** What opens under the row. */
  children: ReactNode;
}

const Uncommitted = ({ row, count }: { row: ListRow; count: number }) => {
  const t = useTranslations('workStatus.row');
  return (
    <span className="flex flex-none items-center gap-1.5 tabular-nums text-[color:var(--color-text-secondary)]">
      <i aria-hidden className="size-1.75" style={{ background: row.agent.sharesWith.length > 0 ? UNOWNED_COLOUR : sessionColour(row.hue) }} />
      {t('uncommitted', { count })}
    </span>
  );
};

const hasNoLine = ({ line, recent, allSubagents }: ListRow['agent']): boolean =>
  line.kind === 'finished' || line.kind === 'ended' || line.kind === 'turn' || (line.kind === 'programs' && line.programs.length === 0) || (line.kind === 'quiet' && recent.length === 0 && allSubagents.length === 0);

/** What the lead does now, or did last; nothing for a session that finished or whose steps are not read. */
function LeadLine({ row, form, nowMs, children }: { row: ListRow; form: RowForm; nowMs: number; children?: ReactNode }) {
  const t = useTranslations('workStatus');
  const { agent } = row;
  const { line } = agent;
  if (hasNoLine(agent)) return null;
  if (line.kind === 'programs') {
    return (
      <span className="block h-5 truncate text-body leading-body text-[color:var(--color-text-secondary)]">{t('row.programs', { programs: line.programs.map(program => t(`load.tool.${program}`)).join(', ') })}</span>
    );
  }
  const step = agent.recent.at(-1);
  const waits = line.kind === 'waitsForSubagents' || (agent.allSubagents.length > 0 && (!step || (step.endedAtMs !== null && nowMs - step.endedAtMs > WAITS_AFTER_MS)));
  const noCpuSinceMs = line.kind === 'step' ? line.noCpuSinceMs : null;
  const width = form.list.width - TEXT_INSET_PX - (children || noCpuSinceMs !== null ? NOTE_PX : 0);
  return (
    <span className={cn(LINE_CLASS, 'h-5 text-body leading-body')}>
      {waits ? (
        <span className="min-w-0 flex-1 truncate text-[color:var(--color-text-secondary)]">{t('row.waitsForSubagents', { count: agent.allSubagents.length })}</span>
      ) : step ? (
        <LiveStepLine step={step} room={Math.floor(width / form.advance.body)} ink="primary" />
      ) : null}
      {noCpuSinceMs !== null ? <NoCpu sinceMs={noCpuSinceMs} nowMs={nowMs} /> : waits ? null : children}
    </span>
  );
}

function NoCpu({ sinceMs, nowMs }: { sinceMs: number; nowMs: number }) {
  const t = useTranslations('workStatus.row');
  const { words } = useAge(sinceMs, nowMs);
  return <span className="flex-none text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{t('noCpu', { age: words })}</span>;
}

function SubagentQuiet({ sinceMs, nowMs }: { sinceMs: number; nowMs: number }) {
  const t = useTranslations('workStatus.row.subagent');
  const { words } = useAge(sinceMs, nowMs);
  return <span className="flex-none tabular-nums text-[color:var(--color-text-primary)]">{t('quiet', { age: words })}</span>;
}

/** The subagents a row has room for; which ones they are holds while the person's hand is in the list. */
function Subagents({ row, form, nowMs, held, all }: { row: ListRow; form: RowForm; nowMs: number; held: boolean; all: boolean }) {
  const t = useTranslations('workStatus');
  const now = shownSubagents(row.agent.allSubagents, all ? Infinity : form.list.subagents);
  const [kept] = useFrozen(now, held);
  const latest = new Map(row.agent.allSubagents.map(subagent => [subagent.number, subagent]));
  if (kept.shown.length === 0) return null;
  const room = Math.floor((form.list.width - TEXT_INSET_PX - SUBAGENT_TYPE_PX) / form.advance.label);
  return (
    <span className="mt-1 block text-label leading-label">
      {kept.shown.map(each => latest.get(each.number) ?? each).map((subagent: RunningSubagent) => (
        <span key={subagent.number} data-testid="monitor-subagent" data-state={subagent.state} className="flex h-5.5 min-w-0 items-center gap-2.5" title={subagent.task ?? undefined}>
          <span className="flex w-28.5 flex-none items-center gap-1.5 text-[color:var(--color-text-tertiary)]">
            <span className="min-w-0 flex-1 truncate">{subagent.type}</span>
            {subagent.step?.running && subagent.state === 'working' ? <RunningBar hue={row.hue} small /> : null}
          </span>
          {subagent.step ? <LiveStepLine step={subagent.step.step} room={room} ink="secondary" /> : <span className="min-w-0 flex-1 truncate text-[color:var(--color-text-secondary)]">{subagent.task}</span>}
          {subagent.state === 'quiet' && subagent.sinceMs !== null ? <SubagentQuiet sinceMs={subagent.sinceMs} nowMs={nowMs} /> : null}
          {subagent.state === 'waiting' ? <span className="flex-none text-[color:var(--color-status-warning)]">{t('group.needsYou')}</span> : null}
        </span>
      ))}
      {kept.more > 0 ? <span className="flex h-5.5 items-center tabular-nums text-[color:var(--color-text-tertiary)]">{t('resources.rest', { count: kept.more })}</span> : null}
    </span>
  );
}

function WorkingRow({ row, form, nowMs, held, open, activity, onSelect }: SessionRowProps) {
  const t = useTranslations('workStatus');
  const { agent } = row;
  const uncommitted = activity?.uncommitted ?? 0;
  const branch = <BranchName branch={agent.branch ?? agent.folder?.split('/').at(-1) ?? ''} className="text-[color:var(--color-text-tertiary)]" />;
  const head = (nameClass: string) => (
    <span className="flex h-5.5 items-center gap-2">
      <SessionTile number={row.number} hue={row.hue} />
      <span className={cn(NAME_CLASS, nameClass)} title={row.name}>{row.name}</span>
      <StateWord row={row} nowMs={nowMs} />
    </span>
  );
  if (form.dense && !open) {
    return (
      <button type="button" aria-expanded={false} onClick={onSelect} className={cn(SELECT_CLASS, 'flex flex-col justify-center px-3')} style={{ height: form.denseHeight }}>
        <span className="block w-full">
          {head('text-body leading-body')}
          <span className="block h-5 pl-6.5">
            {hasNoLine(agent) ? (
              <span className="flex h-5 items-center text-label leading-label">{branch}</span>
            ) : (
              <LeadLine row={row} form={form} nowMs={nowMs}>
                {agent.allSubagents.length > 0 ? <span className="flex-none text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{t('head.subagents', { count: agent.allSubagents.length })}</span> : null}
              </LeadLine>
            )}
          </span>
        </span>
      </button>
    );
  }
  return (
    <button type="button" aria-expanded={open} onClick={onSelect} className={cn(SELECT_CLASS, 'px-3')} style={{ paddingTop: 12 + form.air, paddingBottom: open ? 0 : 10 + form.air }}>
      {head('text-body-lg leading-body-lg')}
      <span className="mt-0.75 block pl-6.5">
        <LeadLine row={row} form={form} nowMs={nowMs} />
        <span className={cn(LINE_CLASS, 'h-5.5 justify-between pb-1 text-label leading-label')}>
          {branch}
          {uncommitted > 0 ? <Uncommitted row={row} count={uncommitted} /> : null}
        </span>
        <Subagents key={String(open)} row={row} form={form} nowMs={nowMs} held={held} all={open} />
      </span>
    </button>
  );
}

function WaitingRow({ row, nowMs, open, card, whole, actions, activity, onSelect, onSeeCommits }: SessionRowProps) {
  const t = useTranslations('workStatus.row');
  const question = useAskQuestion();
  const { ask } = row.agent;
  if (!ask) return null;
  const full = card || open;
  const commits = activity?.commits?.length ?? 0;
  return (
    <>
      <button type="button" aria-expanded={open} onClick={onSelect} className={cn(SELECT_CLASS, full ? 'px-3 pt-3.5' : 'h-16 px-3 pt-2.5')}>
        <span className={cn('flex items-center gap-2', full ? 'h-5.5' : 'h-5')}>
          <SessionTile number={row.number} hue={row.hue} />
          <span className={cn(NAME_CLASS, 'text-body-lg leading-body-lg')} title={row.name}>{row.name}</span>
          <WaitWord sinceMs={ask.sinceMs} nowMs={nowMs} />
        </span>
        {full ? null : <span className="mt-1 block truncate pl-6.5 text-body leading-body text-[color:var(--color-text-primary)]">{question(ask)}</span>}
      </button>
      {full ? (
        <WaitCard
          ask={ask}
          actions={actions}
          whole={whole}
          seeCommits={commits > 0 ? (
            <button type="button" data-testid="monitor-see-commits" onClick={onSeeCommits} className="h-8 rounded-card px-2.5 text-body leading-body text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]">
              {t('seeCommits', { count: commits })}
            </button>
          ) : null}
        />
      ) : null}
    </>
  );
}

/** One session of the list: a request in full or in two lines, or what it does now; opened, its detail stands under it. */
export function SessionRow(props: SessionRowProps) {
  const t = useTranslations('workCard');
  const { row, card, open, divider, onStop, children } = props;
  const waits = row.group === 'needsYou' && row.agent.ask !== null;
  const amber: CSSProperties | undefined = waits ? { backgroundColor: 'var(--color-amber-source-a12)', boxShadow: card || open ? 'inset 0 0 0 1px var(--color-amber-source-a42)' : undefined } : undefined;
  return (
    <li
      data-testid="monitor-row"
      data-glide={row.key}
      data-session={row.key}
      data-state={row.agent.state}
      data-group={row.group}
      className={cn('relative pl-2', waits && 'pb-2')}
    >
      {divider ? <span aria-hidden className="absolute left-5 right-3 top-0 h-px bg-[color:var(--color-divider)]" /> : null}
      <div
        className={cn(waits ? (card || open) && 'motion-swap-in' : ['transition-colors', open ? 'bg-[color:var(--color-elevated)]' : 'hover:bg-[color:var(--color-elevated)]'], 'rounded-panel')}
        style={amber}
      >
        {waits ? <WaitingRow {...props} /> : onStop ? (
          <div className="flex items-center pr-3">
            <div className="min-w-0 flex-1"><WorkingRow {...props} /></div>
            <Button size="sm" variant="ghost" data-testid="monitor-stop" className="flex-none rounded-card bg-[color:var(--color-overlay-3)]" onClick={onStop}>{t('stop')}</Button>
          </div>
        ) : <WorkingRow {...props} />}
        {waits ? null : children}
      </div>
      {waits && children ? <div className="mt-1 rounded-panel bg-[color:var(--color-elevated)] pt-0.5">{children}</div> : null}
    </li>
  );
}
