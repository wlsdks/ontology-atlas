import { useTranslations } from 'use-intl';

import { useNavigate } from '@tanstack/react-router';
import { AGENTS_MODELS_ADDRESS } from '@/shared/config/destinations';
import type { AppAddress } from '@/shared/lib/navigation/app-address';

import { useFirstCodingAgent } from '../model/first-coding-agent';
import type { AgentPanelStage } from '../model/panel-stage';
import { AgentLockedComposer } from './AgentLockedState';

/**
 * The chat agents tab, named in the address: a plain `/agents/` lands on MCP for a folder no agent
 * reads yet, and the dock asks for the agent that answers beside the map.
 */
const AGENTS_CHAT_ADDRESS: AppAddress = { to: '/$locale/agents/', search: { tab: 'agents' } };

/**
 * The strip where the composer will stand while the conversation cannot start: it carries the
 * door that fixes what is missing (open a folder; connect a coding agent, or add a key instead).
 * Nothing in the chat or scope stages.
 */
export function AgentStageFloor({
  stage,
  open,
  onOpenFolder,
}: {
  stage: AgentPanelStage;
  /** A closed panel still holds its strip, and asks detection nothing. */
  open: boolean;
  onOpenFolder?: () => void;
}) {
  const t = useTranslations('vaultAgentPanel');
  const navigate = useNavigate({ from: '/$locale' });
  const agent = useFirstCodingAgent(open && stage.kind === 'no-key');
  return stage.kind === 'no-folder' ? (
    <AgentLockedComposer
      testId="vault-agent-open-folder"
      hint={t('placeholderFirst')}
      actionLabel={t('degraded.noVaultAction')}
      onAction={onOpenFolder}
    />
  ) : stage.kind === 'no-key' ? (
    <AgentLockedComposer
      testId="vault-agent-connect-agent"
      hint={t('placeholderFirst')}
      actionLabel={t('degraded.noKeyConnectAction', { agent })}
      onAction={() => void navigate(AGENTS_CHAT_ADDRESS)}
      secondary={{
        label: t('degraded.noKeyAction'),
        testId: 'vault-agent-open-settings',
        onAction: () => void navigate(AGENTS_MODELS_ADDRESS),
      }}
    />
  ) : null;
}
