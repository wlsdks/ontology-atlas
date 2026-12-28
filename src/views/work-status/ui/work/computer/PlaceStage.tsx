import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useIsComputerPanelOpen } from '@/shared/lib/work-status/computer-panel';

import type { Monitor, MonitorTab } from '../../../model/monitor-view';
import { CleanupSeat } from '../../CleanupSeat';
import { TimelineTab } from '../../timeline/TimelineTab';
import { WorktreesTab } from '../../worktrees/WorktreesTab';

/** The worktrees, or this computer's last minutes, where a task would stand. `listWidth` is what the list takes of the window: the chart chooses its form by the room that is left. */
export function PlaceStage({ monitor, place, conflicts, listWidth, notice }: { monitor: Monitor; place: Exclude<MonitorTab, 'sessions'>; conflicts: number; listWidth: number; notice: ReactNode }) {
  const t = useTranslations('workStatus');
  const isComputerOpen = useIsComputerPanelOpen();
  return (
    <section aria-label={t(place === 'worktrees' ? 'tab.worktrees' : 'resources.chart')} data-testid="work-place" className="motion-swap-in motion-reduce:[animation:none] flex min-h-0 min-w-0 flex-1 flex-col bg-[color:var(--color-elevated)]">
      {notice}
      {place === 'worktrees' ? <WorktreesTab monitor={monitor} conflicts={conflicts} /> : monitor.platform !== 'macos' ? (
        <p data-testid="monitor-platform" className="max-w-prose px-5 pt-6 text-body leading-body text-[color:var(--color-text-secondary)]">{t(`platform.${monitor.platform}`)}</p>
      ) : <TimelineTab monitor={monitor} listWidth={listWidth} />}
      {/* The panel of this computer draws the same one while it stands. */}
      {place === 'worktrees' && !isComputerOpen ? <CleanupSeat /> : null}
    </section>
  );
}
