import { useMemo, useState, type ReactNode } from 'react';
import { GitBranch, Monitor as ComputerMark, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { worktreeGroupsOf } from '@/shared/lib/work-status/signals/worktree-groups';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { Monitor, MonitorTab } from '../../model/monitor-view';
import { heldSamples, NO_SAMPLES, vitalsOf } from '../bar/computer-vitals';
import { useAge } from '../sessions/use-age';
import { shareOf } from './computer-line';
import { rowClass, rowPressClass } from './work-classes';

/** What is no task but opens beside the list like one: the repository's worktrees, and this computer. */
export function Places({ monitor, place, freeGb, hasTrees }: { monitor: Monitor; place: MonitorTab; freeGb: number | null; /** A repository is read, so it has worktrees to tell of. */ hasTrees: boolean }) {
  const t = useTranslations('workStatus');
  const { go } = monitor;
  // Pressed while it is open, a place gives way to the work that was there before.
  const close = () => go.openTab('sessions');
  const isOnTrees = place === 'worktrees';
  const isOnComputer = place === 'resources' || place === 'timeline';
  return (
    <div className="flex-none border-t border-[color:var(--color-divider)] py-2">
      {hasTrees ? <PlaceRow icon={GitBranch} testId="work-worktrees" name={t('tab.worktrees')} isOpen={isOnTrees} onPress={isOnTrees ? close : () => go.openTab('worktrees')}><TreesWords monitor={monitor} /></PlaceRow> : null}
      {/* Linux tells neither load nor ports, so there is nothing to open. A disk that runs short is freed in Resources. */}
      {monitor.platform === 'linux' ? null : (
        <PlaceRow icon={ComputerMark} testId="work-computer" name={t('startWork.computer')} isOpen={isOnComputer} onPress={isOnComputer ? close : freeGb === null ? go.openComputer : () => go.openTab('resources')}><ComputerWords monitor={monitor} freeGb={freeGb} /></PlaceRow>
      )}
    </div>
  );
}

function PlaceRow({ icon: Icon, testId, name, isOpen, onPress, children }: { icon: LucideIcon; testId: string; name: string; isOpen: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <div className={rowClass(isOpen)}>
      <button type="button" data-testid={testId} data-place={testId === 'work-worktrees' ? 'worktrees' : 'computer'} aria-current={isOpen || undefined} onClick={(event) => {
        // The second press of a double click would take back what the first one opened.
        if (event.detail < 2) onPress();
      }} className={cn('grid h-12 grid-cols-[0.875rem_minmax(0,1fr)] content-center items-center gap-x-2.25', rowPressClass(isOpen))}>
        <Icon size={ICON_SIZE.md} aria-hidden className={isOpen ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]'} />
        <span className={cn('truncate text-body-lg leading-body-lg', isOpen ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>{name}</span>
        <span className={cn('col-start-2 truncate text-label leading-label tabular-nums', isOpen ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]')}>{children}</span>
      </button>
    </div>
  );
}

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
  if (freeGb !== null) return <span data-testid="work-disk" className="text-[color:var(--color-status-warning)]">{t.rich('disk.low', { free: freeGb, figure: (chunks) => <span className="font-[var(--font-weight-emphasis)]">{chunks}</span> })}</span>;
  const vitals = vitalsOf(monitor, held);
  const shares = (['cpu', 'memory'] as const).map((id) => ({ id, share: shareOf(vitals[id]) })).filter(({ share }) => share.kind !== 'reading');
  if (shares.length === 0) return t('computer.verdict.first');
  const both = shares.length === 2 && shares[0]!.share.kind === shares[1]!.share.kind ? shares[0]!.share.kind : null;
  if (both === 'unread' || both === 'off') return t(`startWork.vitals.${both}`);
  const staleSinceMs = shares.reduce<number | null>((oldest, { share }) => (share.kind === 'share' && share.staleSinceMs !== null ? Math.min(oldest ?? Infinity, share.staleSinceMs) : oldest), null);
  return (
    <span className="flex gap-2.25">
      {shares.map(({ id, share }) => (
        <span key={id} className={share.kind === 'share' && share.over ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-status-warning)]' : undefined}>
          {share.kind === 'share' ? `${t(`timeline.${id}`)} ${share.percent}%` : share.kind === 'reading' ? null : t(`bar.${share.kind}`, { what: t(`timeline.${id}`) })}
        </span>
      ))}
      {staleSinceMs === null ? null : <FiguresAge sinceMs={staleSinceMs} nowMs={nowMs} />}
    </span>
  );
}

/** How old the figures are, once a later sample is overdue. */
function FiguresAge({ sinceMs, nowMs }: { sinceMs: number; nowMs: number }) {
  const t = useTranslations('workStatus.age');
  return <span data-testid="work-computer-age">{t('ago', { age: useAge(sinceMs, nowMs).words })}</span>;
}
