import { useVaultSessionIdentityScope } from '@/entities/vault-session';
import { turnScreen, useActiveTurn, useTurnDoor, type TurnRun, type TurnScreen } from '@/features/work-run';

import type { useOrganizationAgent } from '../model/organization-turn/use-organization-agent';
import { ConversationDoor } from './ConversationDoor';

const SCREENS = ['organization', 'measures', 'flow', 'deliverables'] as const satisfies readonly TurnScreen[];

const sharesConversation = (screen: TurnScreen) => (SCREENS as readonly TurnScreen[]).includes(screen);

function doing({ phase, line }: TurnRun) {
  if (phase === 'asking') return 'blocked';
  return line.kind === 'writingFile' ? 'editing' : 'planning';
}

/**
 * Opens the folder's one conversation from any of its screens and sends nothing; there is none where
 * no agent can talk. While a turn runs it opens the screen that started it: a screen docking the
 * conversation gives the turn its own write rule and reports, which are not the turn's.
 */
export function OrganizationConversationDoor({ screen, agent, onClose }: {
  screen: (typeof SCREENS)[number];
  agent: Pick<ReturnType<typeof useOrganizationAgent>, 'route' | 'runtime' | 'open' | 'setOpen'>;
  /** The screen's own way to close the dock, which also takes back a request that has not started. */
  onClose: () => void;
}) {
  const active = useActiveTurn(useVaultSessionIdentityScope());
  const openTurn = useTurnDoor();
  if (agent.route !== 'agent' || !agent.runtime) return null;
  const { runtime } = agent;
  const turn = active && active.runtimeId === runtime.id && sharesConversation(turnScreen(active)) ? active : null;
  const press = () => {
    if (agent.open) onClose();
    else if (turn && turnScreen(turn) !== screen) openTurn({ turnId: turn.id, kind: 'conversation' });
    else agent.setOpen(true);
  };
  return (
    <ConversationDoor
      testId="organization-open-conversation"
      agentLabel={runtime.label}
      doing={turn && doing(turn)}
      open={agent.open}
      onToggle={press}
    />
  );
}
