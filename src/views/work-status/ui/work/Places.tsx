import { useMemo, useState, type ReactNode } from 'react';
import { GitBranch, Monitor as ComputerMark, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { worktreeGroupsOf } from '@/shared/lib/work-status/signals/worktree-groups';

import type { Monitor, MonitorTab } from '../../model/monitor-view';
import { heldSamples, NO_SAMPLES, vitalsOf } from '../bar/computer-vitals';
import { useAge } from '../sessions/use-age';
import { shareOf } from './computer-line';
import { FOCUS_CLASS, RAISED_CLASS } from './work-classes';

/** What is no task but opens beside the list like one: the repository's worktrees, and this computer. */
export function Places({ monitor, place, freeGb, hasTrees }: { monitor: Monitor; place: MonitorTab; freeGb: number | null; /** A repository is read, so it has worktrees to tell of. */ hasTrees: boolean }) {
  const t = useTranslations('workStatus');
  const { go } = monitor;
  // Pressed while it is open, a place gives way to the work that was there before.
  const close = () => go.openTab('sessions');
  const isOnTrees = place === 'worktrees';
  const isOnComputer = place === 'resources' || place === 'timeline';
  return (
    <div className={cn('m-2 grid flex-none gap-0.5 rounded-panel p-1', RAISED_CLASS)}>
      {hasTrees ? <PlaceRow icon={GitBranch} testId="work-worktrees" name={t('tab.worktrees')} isOpen={isOnTrees} onPress={isOnTrees ? close : () => go.openTab('worktrees')}><Said><TreesWords monitor={monitor} /></Said></PlaceRow> : null}
      {/* Linux tells neither load nor ports, so there is nothing to open. A disk that runs short is freed in Resources. */}
      {monitor.platform === 'linux' ? null : (
        <PlaceRow icon={ComputerMark} testId="work-computer" name={t('startWork.computer')} isOpen={isOnComputer} onPress={isOnComputer ? close : freeGb === null ? go.openComputer : () => go.openTab('resources')}><ComputerWords monitor={monitor} freeGb={freeGb} /></PlaceRow>
      )}
    </div>
  );
}

function PlaceRow({ icon: Icon, testId, name, isOpen, onPress, children }: { icon: LucideIcon; testId: string; name: string; isOpen: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <button type="button" data-testid={testId} data-place={testId === 'work-worktrees' ? 'worktrees' : 'computer'} aria-current={isOpen || undefined} onClick={(event) => {
      // The second press of a double click would take back what the first one opened.
      if (event.detail < 2) onPress();
    }} className={cn('grid min-h-9 w-full grid-cols-[0.875rem_auto_minmax(0,1fr)] content-center items-center gap-x-2.5 gap-y-1.5 rounded-chip px-2 py-2 text-left transition-colors', isOpen ? 'bg-[color:var(--color-overlay-3)]' : 'hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>
      <Icon size={14} aria-hidden className={isOpen ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]'} />
      <span className={cn('truncate text-body leading-body', isOpen ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>{name}</span>
      {children}
    </button>
  );
}

/** What a place says of itself, at the end of its row. */
const Said = ({ children, ...rest }: { children: ReactNode; 'data-testid'?: string }) => <span {...rest} className="truncate text-right text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{children}</span>;

function TreesWords({ monitor: { worktrees, activity, sessions } }: { monitor: Monitor }) {
  const t = useTranslations('workStatus');
  const groups = useMemo(() => worktreeGroupsOf(worktrees, activity, sessions), [worktrees, activity, sessions]);
  // Told once every one is read: a figure that counts up as they come would say something is happening.
  if (groups.length === 0 || groups.some(({ lines }) => lines.some(({ left }) => left.kind === 'reading'))) return t('computer.verdict.first');
  const countOf = (key: 'unfinished' | 'merged') => groups.find((group) => group.key === key)?.lines.length ?? 0;
  const [unfinished, merged] = [countOf('unfinished'), countOf('merged')];
  const words = [unfinished > 0 ? t('trees.countUnfinished', { count: unfinished }) : null, merged > 0 ? t('trees.countMerged', { count: merged }) : null].filter((each) => each !== null);
  return words.length === 2 ? t('trees.join', { first: words[0]!, second: words[1]! }) : (words[0] ?? t('trees.unchanged'));
}

function ComputerWords({ monitor, freeGb }: { monitor: Monitor; freeGb: number | null }) {
  const t = useTranslations('workStatus');
  const { load: { sample }, nowMs } = monitor;
  const [samples, setSamples] = useState(NO_SAMPLES);
  const held = heldSamples(samples, sample, nowMs);
  if (held !== samples) setSamples(held);
  if (freeGb !== null) return <Said data-testid="work-disk"><span className="text-[color:var(--color-status-warning)]">{t.rich('disk.low', { free: freeGb, figure: (chunks) => <span className="font-[var(--font-weight-emphasis)]">{chunks}</span> })}</span></Said>;
  const vitals = vitalsOf(monitor, held);
  const shares = (['cpu', 'memory'] as const).map((id) => ({ id, share: shareOf(vitals[id]) })).filter(({ share }) => share.kind !== 'reading');
  if (shares.length === 0) return <Said>{t('computer.verdict.first')}</Said>;
  const both = shares.length === 2 && shares[0]!.share.kind === shares[1]!.share.kind ? shares[0]!.share.kind : null;
  if (both === 'unread' || both === 'off') return <Said>{t(`startWork.vitals.${both}`)}</Said>;
  const staleSinceMs = shares.reduce<number | null>((oldest, { share }) => (share.kind === 'share' && share.staleSinceMs !== null ? Math.min(oldest ?? Infinity, share.staleSinceMs) : oldest), null);
  return (
    <>
      {staleSinceMs === null ? null : <Said><FiguresAge sinceMs={staleSinceMs} nowMs={nowMs} /></Said>}
      <span className="col-start-2 -col-end-1 grid grid-cols-2 gap-x-3.5">
        {shares.map(({ id, share }) => share.kind === 'share' ? <Gauge key={id} name={t(`timeline.${id}`)} percent={share.percent} isOver={share.over} /> : (
          <span key={id} className="truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{share.kind === 'reading' ? null : t(`bar.${share.kind}`, { what: t(`timeline.${id}`) })}</span>
        ))}
      </span>
    </>
  );
}

/** How much of one thing is in use, as a figure over a line that fills. */
function Gauge({ name, percent, isOver }: { name: string; percent: number; isOver: boolean }) {
  return (
    <span className={cn('grid min-w-0 gap-1 text-label leading-label tabular-nums', isOver ? 'text-[color:var(--color-status-warning)]' : 'text-[color:var(--color-text-tertiary)]')}>
      <span className="flex justify-between gap-1"><span className="truncate">{name}</span> <span className={isOver ? 'font-[var(--font-weight-emphasis)]' : 'text-[color:var(--color-text-secondary)]'}>{percent}%</span></span>
      <span aria-hidden className="h-0.75 overflow-hidden rounded-full bg-[color:var(--color-overlay-3)]"><span className="block h-full rounded-full bg-current transition-[width] duration-[var(--motion-base)] motion-reduce:transition-none" style={{ width: `${percent}%` }} /></span>
    </span>
  );
}

/** How old the figures are, once a later sample is overdue. */
function FiguresAge({ sinceMs, nowMs }: { sinceMs: number; nowMs: number }) {
  const t = useTranslations('workStatus.age');
  return <span data-testid="work-computer-age">{t('ago', { age: useAge(sinceMs, nowMs).words })}</span>;
}
