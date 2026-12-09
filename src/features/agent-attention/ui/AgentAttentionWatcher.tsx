import { useAgentAttentionWatch } from '../model/use-agent-attention';
import type { ObservedRunsStore } from '../model/attention-sources';

/** Draws nothing: it tells the person, outside the window, when an agent needs them. */
export function AgentAttentionWatcher({ runs }: { runs: ObservedRunsStore }) {
  useAgentAttentionWatch(runs);
  return null;
}
