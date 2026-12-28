import { useId, useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { changedWorksOf, keptInPlace, type ChangedWork } from '../../../model/changed-works';
import type { Monitor } from '../../../model/monitor-view';
import { useAge } from '../../sessions/use-age';
import { FilePath } from '../FilePath';
import { FOCUS_CLASS } from '../work-classes';

const MOST = 5;
const JUST_NOW_MS = 60_000;

/** What is changed and not committed in the repository, for whoever is about to start on the same files. A press goes to the work that changed them. */
export function ChangedElsewhere({ monitor, taskIn, onOpenTask }: { monitor: Monitor; /** The task whose folder a worktree is. */ taskIn: (path: string) => { id: string; name: string } | null; onOpenTask: (id: string) => void }) {
  const t = useTranslations('workStatus');
  const titleId = useId();
  const { worktrees, activity, sessions, go, nowMs } = monitor;
  const { works, order } = useMemo(() => changedWorksOf(worktrees, activity, sessions), [worktrees, activity, sessions]);
  const [kept, setKept] = useState<readonly string[]>([]);
  const keys = keptInPlace(kept, order, MOST);
  if (keys !== kept) setKept(keys);
  const shown = keys.flatMap((key) => works.get(key) ?? []);
  const rest = order.filter((key) => !keys.includes(key)).length;
  if (shown.length === 0) return null;
  const open = (work: ChangedWork) => {
    const task = taskIn(work.worktree.path);
    if (task) onOpenTask(task.id);
    else if (work.session) go.select(work.session.key);
    else go.openTab('worktrees');
  };
  return (
    <section aria-labelledby={titleId} data-testid="work-changed" className="motion-swap-in mt-3 motion-reduce:[animation:none]">
      <div className="flex items-baseline justify-between gap-4 pb-1.5">
        <h3 id={titleId} className="text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]">{t('startWork.changedByOthers')}</h3>
        <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('field.changed')}</span>
      </div>
      <ul>
        {shown.map((work) => (
          <li key={work.key} data-testid="work-changed-row">
            <ChangedRow work={work} name={taskIn(work.worktree.path)?.name ?? work.session?.name ?? null} nowMs={nowMs} onPress={() => open(work)} />
          </li>
        ))}
      </ul>
      {rest > 0 ? <button type="button" data-testid="work-changed-rest" onClick={() => go.openTab('worktrees')} className={cn('-mx-3 h-8 rounded-card px-3 text-body leading-body tabular-nums text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS)}>{t('resources.rest', { count: rest })}</button> : null}
    </section>
  );
}

function ChangedRow({ work: { worktree, uncommitted, latest }, name: given, nowMs, onPress }: { work: ChangedWork; name: string | null; nowMs: number; onPress: () => void }) {
  const t = useTranslations('workStatus');
  const branch = worktree.branch ?? worktree.path.split('/').at(-1) ?? '';
  // A session without a name goes by its branch, which stands here already.
  const name = given === branch ? null : given;
  return (
    <button type="button" onClick={onPress} className={cn('-mx-3 grid h-14 w-[calc(100%+1.5rem)] grid-cols-[15rem_minmax(0,1fr)_4.5rem] content-center gap-x-4 rounded-card px-3 text-left transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>
      <span className="min-w-0">
        {name === null ? null : <span className="block truncate text-body leading-body text-[color:var(--color-text-primary)]" title={name}>{name}</span>}
        <span className={cn('block truncate font-terminal text-code leading-code', name === null ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]')} title={branch}>{branch}</span>
      </span>
      {uncommitted === 0 ? <span className="text-body leading-body text-[color:var(--color-text-tertiary)]">{t('trees.unchanged')}</span> : (
        <span className="min-w-0">
          {latest ? <FilePath path={latest.path} className="h-5 items-center text-[color:var(--color-text-secondary)]" /> : <span className="block text-body leading-body text-[color:var(--color-text-secondary)]">{t('row.uncommitted', { count: uncommitted })}</span>}
          {latest && uncommitted > 1 ? <span className="block text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{t('field.moreFiles', { count: uncommitted - 1 })}</span> : null}
        </span>
      )}
      <span className="text-right text-label leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{uncommitted === 0 || latest?.atMs == null ? null : nowMs - latest.atMs < JUST_NOW_MS ? t('startWork.pane.now') : <Ago sinceMs={latest.atMs} nowMs={nowMs} />}</span>
    </button>
  );
}

function Ago({ sinceMs, nowMs }: { sinceMs: number; nowMs: number }) {
  const t = useTranslations('workStatus.age');
  return t('ago', { age: useAge(sinceMs, nowMs).words });
}
