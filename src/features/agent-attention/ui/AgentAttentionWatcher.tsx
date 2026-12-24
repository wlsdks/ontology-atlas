import type { ObservedRunsStore } from '@/shared/lib/agent-runs/observed-runs';

import { useAgentAttentionWatch } from '../model/use-agent-attention';

/** Draws nothing: it tells the person, outside the window, when an agent needs them. */
export function AgentAttentionWatcher({ runs }: { runs: ObservedRunsStore }) {
  useAgentAttentionWatch(runs);
  return null;
}
