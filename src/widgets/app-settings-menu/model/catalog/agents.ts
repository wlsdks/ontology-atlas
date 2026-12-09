import { AGENTS_MODELS_ADDRESS, DESTINATION_ADDRESS } from '@/shared/config/destinations';
import type { SettingsCatalogEntry } from './settings-catalog-entry';

export const AGENTS_CATALOG: readonly SettingsCatalogEntry[] = [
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
  },
  {
    id: 'agent-default-model',
    section: 'agents',
    labelKey: 'agentDefaults.conversationModelLabel',
    keywordsKey: 'agentDefaults.modelKeywords',
  },
  {
    id: 'agent-default-automations',
    section: 'agents',
    labelKey: 'agentDefaults.automationsRuntimeLabel',
    keywordsKey: 'agentDefaults.automationsKeywords',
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
    id: 'door-mcp',
    section: 'agents',
    labelKey: 'settingsAgents.mcpLabel',
    keywordsKey: 'settingsAgents.mcpKeywords',
    address: DESTINATION_ADDRESS.mcp,
  },
];
