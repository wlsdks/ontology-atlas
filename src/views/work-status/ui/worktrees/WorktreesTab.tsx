import { useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { BrushCleaning } from 'lucide-react';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { worktreeGroupsOf } from '@/shared/lib/work-status/signals/worktree-groups';
import { isCleanupAvailable } from '@/shared/lib/work-status/tauri-cleanup';
import { Button } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { cleanupStanding, pressCleanup, putBackAsked, putBackCount, removedCount, useCleanup, useCutOffRemoval } from '../../model/cleanup-run';
import type { Monitor } from '../../model/monitor-view';
import { WorktreeLineRow } from './WorktreeLineRow';

const subscribe = () => () => {};
const serverSnapshot = () => false;
const CONFLICTS_SEARCH = { view: 'conflicts' } as const;

export function CleanupButton({ root, baseBranch }: { root: string; baseBranch: string }) {
  const t = useTranslations('workStatus.cleanup');
  const cleanup = useCleanup();
  const standing = cleanupStanding(cleanup);
  const finished = standing === 'removed' ? t('header.done', { count: removedCount(cleanup) })
    : standing === 'puttingBack' ? t('title.puttingBack')
      : t('putBack.done', { count: putBackCount(cleanup), total: putBackAsked(cleanup) });
  const hint = t('buttonHint', { base: baseBranch });
  return (
    <Button size="sm" variant="ghost" data-testid="work-status-cleanup" title={hint} aria-description={hint} className="bg-[color:var(--color-overlay-2)] tabular-nums" onClick={() => void pressCleanup(root)}>
      <BrushCleaning size={ICON_SIZE.md} aria-hidden />
      {!cleanup.open && cleanup.phase === 'removing' ? t('header.running', { done: removedCount(cleanup), total: cleanup.rows.length })
        : !cleanup.open && cleanup.phase === 'done' && cleanup.root === root ? finished
          : t('button')}
    </Button>
  );
}

function GroupHeading({ label, count, children }: { label: string; count: number; children?: ReactNode }) {
  return (
    <div className="flex h-15 items-end gap-2.5 px-4 pb-3">
      <h2 className="text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{label}</h2>
      <span className="text-body leading-body-lg tabular-nums text-[color:var(--color-text-tertiary)]">{count}</span>
      {children ? <div className="-mb-1 ml-auto flex items-center">{children}</div> : null}
    </div>
  );
}

/** What is unfinished in every worktree Git lists, what is unchanged, and what the base already holds. */
export function WorktreesTab({ monitor, conflicts }: { monitor: Monitor; conflicts: number }) {
  const t = useTranslations('workStatus');
  const { worktrees, activity, sessions, selected, baseBranch, root, nowMs, go } = monitor;
  const groups = useMemo(() => worktreeGroupsOf(worktrees, activity, sessions), [worktrees, activity, sessions]);
  const cleanupAvailable = useSyncExternalStore(subscribe, isCleanupAvailable, serverSnapshot);
  // The cleanup asks origin first, so it stands here before Git knows of a merge.
  const isAlone = worktrees.length === 1;
  const isCutOff = useCutOffRemoval(root, cleanupAvailable && isAlone);
  const canClean = cleanupAvailable && (worktrees.length > 1 || (isAlone && isCutOff));
  const shown = canClean && !groups.some(({ key }) => key === 'merged') ? [...groups, { key: 'merged' as const, lines: [] }] : groups;

  const list = useRef<HTMLDivElement>(null);
  const selectedKey = selected?.key ?? null;
  useEffect(() => {
    if (selectedKey !== null) list.current?.querySelector('[data-marked]')?.scrollIntoView({ block: 'nearest' });
  }, [selectedKey]);
  const onSelect = (key: string) => go.select(key === selectedKey ? null : key);

  return (
    <div ref={list} data-testid="monitor-worktrees" className="min-h-0 flex-1 overflow-y-auto pb-[var(--page-bottom-breath)] pl-8 pr-3 min-[1800.02px]:pl-14.5">
      {worktrees.length === 0 ? <p className="px-4 pt-6 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('computer.verdict.first')}</p> : null}
      {shown.map(({ key, lines }, place) => (
        <section key={key} data-testid={`worktree-group-${key}`} aria-label={t(`trees.${key}`)}>
          <GroupHeading label={t(`trees.${key}`)} count={lines.length}>
            {place === 0 && conflicts > 0 ? (
              <Link {...DESTINATION_ADDRESS.architecture} search={CONFLICTS_SEARCH} data-testid="work-status-conflicts" className="rounded-chip text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-status-warning)] underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]">
                {t('header.conflicts', { count: conflicts })}
              </Link>
            ) : null}
            {key === 'merged' && canClean ? <CleanupButton root={root} baseBranch={baseBranch ?? 'main'} /> : null}
          </GroupHeading>
          <ul className="flex flex-col gap-1">
            {lines.map(line => (
              <WorktreeLineRow key={line.worktree.id} line={line} activity={activity.get(line.worktree.id)} baseBranch={baseBranch} selected={selected} onSelect={onSelect} nowMs={nowMs} />
            ))}
          </ul>
        </section>
      ))}
      {worktrees.length === 1 && worktrees[0].mainCheckout ? <p data-testid="monitor-only-main" className="px-4 pt-6 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('trees.onlyMain')}</p> : null}
    </div>
  );
}
