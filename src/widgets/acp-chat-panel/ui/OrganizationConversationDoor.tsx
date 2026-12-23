import { useVaultSessionIdentityScope } from '@/entities/vault-session';
import { turnScreen, useActiveTurn } from '@/features/work-run';

import type { useOrganizationAgent } from '../model/organization-turn/use-organization-agent';
import { ConversationDoor } from './ConversationDoor';

/** Opens the folder's one conversation from any of its screens and sends nothing; there is none where no agent can talk. */
export function OrganizationConversationDoor({ agent, onClose }: {
  agent: Pick<ReturnType<typeof useOrganizationAgent>, 'route' | 'runtime' | 'open' | 'setOpen' | 'activity'>;
  /** The screen's own way to close the dock, which also takes back a request that has not started. */
  onClose: () => void;
}) {
  const turn = useActiveTurn(useVaultSessionIdentityScope());
  if (agent.route !== 'agent' || !agent.runtime) return null;
  const { runtime } = agent;
  // A dock not opened on this screen yet holds no conversation to report a turn another screen started.
  const elsewhere = turn && turn.runtimeId === runtime.id && !['library', 'unverified'].includes(turnScreen(turn))
    ? turn.phase === 'asking' ? 'blocked' : 'planning'
    : null;
  return (
    <ConversationDoor
      testId="organization-open-conversation"
      agentLabel={runtime.label}
      doing={agent.activity?.state ?? elsewhere}
      open={agent.open}
      onToggle={() => (agent.open ? onClose() : agent.setOpen(true))}
    />
  );
}
