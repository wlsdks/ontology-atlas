import type { Feature } from '@/shared/lib/features/feature';

import { attention } from './model/attention-switches';
import { AgentAttentionWatcher } from './ui/AgentAttentionWatcher';
import { AttentionSettings } from './ui/AttentionSettings';

export const feature: Feature<'agentAttention'> = {
  id: 'agentAttention',
  shell: AgentAttentionWatcher,
  settings: {
    section: 'notify',
    rows: [
      { id: 'agentAttention.waiting', labelKey: 'agentAttention.settings.waitingLabel', keywordsKey: 'agentAttention.keywords.moments', onOff: attention.waiting },
      { id: 'agentAttention.finished', labelKey: 'agentAttention.settings.finishedLabel', keywordsKey: 'agentAttention.keywords.moments', onOff: attention.finished },
      { id: 'agentAttention.failed', labelKey: 'agentAttention.settings.failedLabel', keywordsKey: 'agentAttention.keywords.moments', onOff: attention.failed },
      { id: 'agentAttention.system', labelKey: 'agentAttention.settings.systemLabel', keywordsKey: 'agentAttention.keywords.delivery', onOff: attention.systemNotification },
      { id: 'agentAttention.dock', labelKey: 'agentAttention.settings.dockSearchLabel', keywordsKey: 'agentAttention.keywords.delivery', onOff: attention.dock },
      { id: 'agentAttention.test', labelKey: 'agentAttention.settings.testLabel', keywordsKey: 'agentAttention.keywords.test' },
    ],
    group: AttentionSettings,
  },
};
