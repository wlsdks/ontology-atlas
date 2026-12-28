import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { closeCleanupDialog, confirmCleanup, hideCleanup, putBackRemoved, useCleanup } from '../../../model/cleanup-run';
import type { Monitor, MonitorTab } from '../../../model/monitor-view';
import { CleanupDialog, type CleanupDialogActions } from '../../CleanupDialog';
import { ResourcesTab } from '../../resources/ResourcesTab';
import { TimelineTab } from '../../timeline/TimelineTab';
import { WorktreesTab } from '../../worktrees/WorktreesTab';

const CLEANUP_ACTIONS: CleanupDialogActions = { onConfirm: confirmCleanup, onHide: hideCleanup, onPutBack: putBackRemoved, onClose: closeCleanupDialog };
const STAGE_CLASS = 'motion-swap-in motion-reduce:[animation:none] flex min-h-0 min-w-0 flex-1 flex-col bg-[color:var(--color-elevated)]';

/** A place from the list's foot, where a task would stand. `listWidth` is what the list takes of the window: these views choose their form by the room that is left. */
export function PlaceStage({ monitor, place, conflicts, listWidth, notice }: { monitor: Monitor; place: Exclude<MonitorTab, 'sessions'>; conflicts: number; listWidth: number; notice: ReactNode }) {
  const t = useTranslations('workStatus');
  const cleanup = useCleanup();
  // Resources starts one too, once no build output is left to clear.
  const dialog = cleanup.phase === 'idle' ? null : <CleanupDialog state={cleanup} actions={CLEANUP_ACTIONS} />;
  if (place === 'worktrees') {
    return (
      <section aria-label={t('tab.worktrees')} data-testid="work-place" className={STAGE_CLASS}>
        {notice}
        <WorktreesTab monitor={monitor} conflicts={conflicts} />
        {dialog}
      </section>
    );
  }
  return (
    <section role="tabpanel" id={`monitor-tabpanel-${place}`} aria-labelledby={`monitor-tab-${place}`} data-testid="work-place" className={STAGE_CLASS}>
      {notice}
      {monitor.platform !== 'macos' ? (
        <p data-testid="monitor-platform" className="max-w-prose px-5 pt-6 text-body leading-body text-[color:var(--color-text-secondary)]">{t(`platform.${monitor.platform}`)}</p>
      ) : place === 'resources' ? <ResourcesTab monitor={monitor} listWidth={listWidth} /> : <TimelineTab monitor={monitor} listWidth={listWidth} />}
      {dialog}
    </section>
  );
}
