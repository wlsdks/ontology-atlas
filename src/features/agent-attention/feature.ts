import { defineFeature } from '@/shared/lib/features/define-feature';

import { AgentAttentionWatcher } from './ui/AgentAttentionWatcher';
import { AttentionSettings } from './ui/AttentionSettings';

export const feature = defineFeature({
  id: 'agentAttention',
  shell: AgentAttentionWatcher,
  settings: {
    section: 'notify',
    rows: [
      { id: 'attention-waiting', labelKey: 'agentAttention.settings.waitingLabel', keywordsKey: 'agentAttention.keywords.moments' },
      { id: 'attention-finished', labelKey: 'agentAttention.settings.finishedLabel', keywordsKey: 'agentAttention.keywords.moments' },
      { id: 'attention-failed', labelKey: 'agentAttention.settings.failedLabel', keywordsKey: 'agentAttention.keywords.moments' },
      { id: 'attention-system-notification', labelKey: 'agentAttention.settings.systemLabel', keywordsKey: 'agentAttention.keywords.delivery' },
      { id: 'attention-dock', labelKey: 'agentAttention.settings.dockSearchLabel', keywordsKey: 'agentAttention.keywords.delivery' },
      { id: 'attention-test', labelKey: 'agentAttention.settings.testLabel', keywordsKey: 'agentAttention.keywords.test' },
    ],
    group: AttentionSettings,
  },
});
