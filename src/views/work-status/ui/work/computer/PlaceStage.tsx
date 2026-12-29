import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useIsComputerPanelOpen } from '@/shared/lib/work-status/computer-panel';
import { CleanupSeat, type Monitor } from '@/widgets/work-monitor';

import { WorktreesTab } from '../../worktrees/WorktreesTab';

/** The worktrees, where a task would stand. */
export function PlaceStage({ monitor, conflicts, notice }: { monitor: Monitor; conflicts: number; notice: ReactNode }) {
  const t = useTranslations('workStatus');
  const isComputerOpen = useIsComputerPanelOpen();
  return (
    <section aria-label={t('tab.worktrees')} data-testid="work-place" className="motion-swap-in motion-reduce:[animation:none] flex min-h-0 min-w-0 flex-1 flex-col bg-[color:var(--color-elevated)]">
      {notice}
      <WorktreesTab monitor={monitor} conflicts={conflicts} />
      {/* The panel of this computer draws the same one while it stands. */}
      {isComputerOpen ? null : <CleanupSeat />}
    </section>
  );
}
