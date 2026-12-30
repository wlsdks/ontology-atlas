import { useSyncExternalStore } from 'react';
import { BrushCleaning } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { isCleanupAvailable } from '@/shared/lib/work-status/tauri-cleanup';
import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { useCleanupPress, useCutOffRemoval, type Monitor } from '@/widgets/work-monitor';

const subscribe = () => () => {};
const serverSnapshot = () => false;

/** The cleanup asks origin first, so it is offered before Git knows here of a merge. */
function useCanClean({ worktrees, root }: Pick<Monitor, 'worktrees' | 'root'>): boolean {
  const isAvailable = useSyncExternalStore(subscribe, isCleanupAvailable, serverSnapshot);
  const isAlone = worktrees.length === 1;
  const isCutOff = useCutOffRemoval(root, isAvailable && isAlone);
  return isAvailable && (worktrees.length > 1 || (isAlone && isCutOff));
}

/** In the title bar while the board stands, so that it is always at one place. */
export function BoardCleanup({ monitor }: { monitor: Monitor }) {
  return useCanClean(monitor) ? <CleanupButton root={monitor.root} baseBranch={monitor.baseBranch} /> : null;
}

export function CleanupButton({ root, baseBranch }: { root: string; baseBranch: string | null }) {
  const t = useTranslations('workStatus.cleanup');
  const { label, hint, press } = useCleanupPress(root, baseBranch, t('button'));
  return (
    <Button size="xs" variant="fill" data-testid="work-status-cleanup" title={hint} aria-description={hint} className="tabular-nums" onClick={press}>
      <BrushCleaning size={ICON_SIZE.sm} aria-hidden />
      {label}
    </Button>
  );
}
