import { defineFeature } from '@/shared/lib/features/define-feature';

import { AgentAttentionWatcher } from './ui/AgentAttentionWatcher';

export const feature = defineFeature({ id: 'agentAttention', shell: AgentAttentionWatcher });
