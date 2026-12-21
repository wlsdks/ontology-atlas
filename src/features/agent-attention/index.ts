export { AgentAttentionWatcher } from './ui/AgentAttentionWatcher';
export {
  chatWaits,
  usePublishChatWait,
  type ChatWait,
  type ChatWaitChoice,
  type ChatWaitResponder,
  type ChatWaitResponse,
} from './model/chat-waits';
export type { ChatWaitAnswer } from '@/shared/lib/agent-chat/chat-wait-answer';
export { useOpenWhereWaiting } from './model/open-where-waiting';
export {
  sendAttentionTest,
  useAttentionReadiness,
  type AttentionReadinessState,
  type AttentionTestResult,
} from './model/use-attention-readiness';
