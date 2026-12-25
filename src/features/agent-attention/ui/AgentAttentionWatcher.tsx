import type { ObservedRunsStore } from '@/shared/lib/agent-runs/observed-runs';

import { useAgentAttentionWatch } from '../model/use-agent-attention';
import { useDiskNotice } from '../model/use-disk-notice';

/** Draws nothing: it tells the person, outside the window, when an agent needs them or the disk runs out. */
export function AgentAttentionWatcher({ runs }: { runs: ObservedRunsStore }) {
  useAgentAttentionWatch(runs);
  useDiskNotice();
  return null;
}
