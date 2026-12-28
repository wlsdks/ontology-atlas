import { useTranslations } from 'use-intl';
import { KeyRound, Plug } from 'lucide-react';
import { DESTINATION_ICON } from '@/shared/config/destinations';
import { handStandingOf, useHandState } from '@/features/mac-hand';
import { AGENTS_MODELS_ADDRESS, DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { useAiConnection } from '../../model/use-ai-connection';
import { AgentDefaultsSettings } from '../pane-settings/AgentDefaultsSettings';
import { AskBeforeEveryWriteSettings } from '../pane-settings/AskBeforeEveryWriteSettings';
import { ChatSettings } from '../pane-settings/ChatSettings';
import { WikiWriteModeSettings } from '../pane-settings/WikiWriteModeSettings';
import { SettingsDoorRow, SettingsGroup } from '../settings-primitives';

function ModelsDoor({ onLeave }: { onLeave: () => void }) {
  const t = useTranslations('settingsAgents');
  const { statuses, keysRead } = useAiConnection({ vaultHandle: null });
  const keyCount = Object.values(statuses).filter((status) => status?.stored).length;
  const caption = keysRead ? t('modelsCaptionKeys', { count: keyCount }) : undefined;
  return (
    <SettingsDoorRow
      settingId="door-models"
      testId="app-settings-door-models"
      label={t('modelsLabel')}
      caption={caption}
      icon={KeyRound}
      address={AGENTS_MODELS_ADDRESS}
      onLeave={onLeave}
    />
  );
}

/** Only where this build has the hand, on a Mac. */
function HandDoor({ onLeave }: { onLeave: () => void }) {
  const t = useTranslations('settingsAgents');
  const hand = useHandState();
  if (!hand?.isOffered) return null;
  return (
    <SettingsDoorRow
      settingId="door-atlas-hand"
      testId="app-settings-door-atlas-hand"
      label={t('handLabel')}
      caption={t('handCaption', { state: t(`handState.${handStandingOf(hand)}`) })}
      icon={DESTINATION_ICON.atlasHand}
      address={DESTINATION_ADDRESS.atlasHand}
      onLeave={onLeave}
    />
  );
}

export function AgentsPane({ onClose }: { onClose: () => void }) {
  const t = useTranslations('settingsAgents');
  return (
    <div className="grid min-w-0 gap-4" data-testid="app-settings-agents-pane">
      <SettingsGroup label={t('chatHeading')} testId="app-settings-agents-chat">
        <ChatSettings />
      </SettingsGroup>
      <SettingsGroup label={t('writesHeading')} testId="app-settings-agents-writes">
        <AskBeforeEveryWriteSettings />
        <WikiWriteModeSettings />
      </SettingsGroup>
      <AgentDefaultsSettings />
      <SettingsGroup label={t('doorsHeading')} testId="app-settings-agents-doors">
        <SettingsDoorRow
          settingId="door-coding-tools"
          testId="app-settings-door-coding-tools"
          label={t('codingToolsLabel')}
          caption={t('codingToolsCaption')}
          icon={DESTINATION_ICON.agents}
          address={DESTINATION_ADDRESS.agents}
          onLeave={onClose}
        />
        <ModelsDoor onLeave={onClose} />
        <HandDoor onLeave={onClose} />
        <SettingsDoorRow
          settingId="door-mcp"
          testId="app-settings-door-mcp"
          label={t('mcpLabel')}
          caption={t('mcpCaption')}
          icon={Plug}
          address={DESTINATION_ADDRESS.mcp}
          onLeave={onClose}
        />
      </SettingsGroup>
    </div>
  );
}
