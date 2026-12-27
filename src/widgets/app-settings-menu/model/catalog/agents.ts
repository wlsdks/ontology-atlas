import { isHandOffered } from '@/features/mac-hand';
import { AGENTS_HAND_ADDRESS, AGENTS_MODELS_ADDRESS, DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { commandKey } from '@/shared/lib/keyboard/command-key';
import {
  AUTOMATIC,
  readAgentDefaults,
  subscribeToAgentDefaults,
  writeConversationModelDefault,
  writeConversationRuntimeDefault,
  type AgentDefaults,
} from '@/shared/lib/preferences/agent-default-preferences';
import { chatSendKey } from '@/shared/lib/preferences/agent-default-preferences';
import { chatTextSize } from '@/shared/lib/preferences/text-size';
import { definedSettingPreference, settingPreference } from '@/shared/lib/settings/setting-preference';
import type { SettingsCatalogEntry } from '@/shared/lib/settings/settings-entry';
import { choiceName } from '@/shared/lib/settings/value-names';

/** One field of the stored agent defaults; `Automatic` is every field's default. */
function agentDefaultPreference(read: (defaults: AgentDefaults) => string, reset: () => void) {
  return settingPreference({
    read: () => read(readAgentDefaults()),
    fallback: AUTOMATIC,
    reset,
    subscribe: subscribeToAgentDefaults,
  });
}

export const AGENTS_CATALOG: readonly SettingsCatalogEntry[] = [
  {
    id: 'chat-text-size',
    section: 'agents',
    labelKey: 'settingsAgents.chatTextSizeLabel',
    keywordsKey: 'settingsAgents.chatTextSizeKeywords',
    preference: definedSettingPreference(chatTextSize),
    valueName: choiceName('settingsScreen.textSize'),
  },
  {
    id: 'chat-send-key',
    section: 'agents',
    labelKey: 'settingsAgents.chatSendKeyLabel',
    keywordsKey: 'settingsAgents.chatSendKeyKeywords',
    preference: definedSettingPreference(chatSendKey),
    valueName: (key) => (key === 'enter' ? { text: 'Enter' } : key === 'command-enter' ? { text: `${commandKey()}Enter` } : null),
  },
  {
    id: 'ask-before-every-write',
    section: 'agents',
    labelKey: 'settings.askBeforeEveryWriteLabel',
    keywordsKey: 'settingsAgents.askBeforeEveryWriteKeywords',
  },
  {
    id: 'wiki-write-mode',
    section: 'agents',
    labelKey: 'settings.wikiWriteModeLabel',
    keywordsKey: 'settingsAgents.wikiWriteModeKeywords',
  },
  {
    id: 'agent-default-conversation',
    section: 'agents',
    labelKey: 'agentDefaults.conversationRuntimeLabel',
    keywordsKey: 'agentDefaults.conversationKeywords',
    // A new tool starts on its own model choice, so this reset also puts the model back.
    preference: agentDefaultPreference(
      (defaults) => defaults.conversation.runtime,
      () => writeConversationRuntimeDefault(AUTOMATIC),
    ),
  },
  {
    id: 'agent-default-model',
    section: 'agents',
    labelKey: 'agentDefaults.conversationModelLabel',
    keywordsKey: 'agentDefaults.modelKeywords',
    preference: agentDefaultPreference(
      (defaults) => defaults.conversation.model,
      () => writeConversationModelDefault(AUTOMATIC),
    ),
  },
  {
    id: 'door-coding-tools',
    section: 'agents',
    labelKey: 'settingsAgents.codingToolsLabel',
    keywordsKey: 'settingsAgents.codingToolsKeywords',
    address: DESTINATION_ADDRESS.agents,
  },
  {
    id: 'door-models',
    section: 'agents',
    labelKey: 'settingsAgents.modelsLabel',
    keywordsKey: 'settingsAgents.modelsKeywords',
    address: AGENTS_MODELS_ADDRESS,
  },
  {
    id: 'door-atlas-hand',
    section: 'agents',
    labelKey: 'settingsAgents.handLabel',
    keywordsKey: 'settingsAgents.handKeywords',
    address: AGENTS_HAND_ADDRESS,
    available: isHandOffered,
  },
  {
    id: 'door-mcp',
    section: 'agents',
    labelKey: 'settingsAgents.mcpLabel',
    keywordsKey: 'settingsAgents.mcpKeywords',
    address: DESTINATION_ADDRESS.mcp,
  },
];
