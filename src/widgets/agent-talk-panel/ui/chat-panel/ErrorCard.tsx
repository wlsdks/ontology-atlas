import { RotateCcw } from 'lucide-react';

import { wordsAbout } from '@/shared/lib/agent-chat/talk/talk-program';
import { openRefusalOf, type readAcpTrouble } from '@/features/acp-session';
import { OpenTerminal } from '@/features/talk-box';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { AGENTS_CHAT_ADDRESS, MCP_CONNECTORS_ADDRESS } from '@/shared/config/destinations';
import { Chip } from '@/shared/ui';
import { CHAT_ERROR_ACTIONS_CLASS, CHAT_ERROR_RAW_CLASS, ChatErrorCard, ChatErrorDetails } from '@/shared/ui/agent-dock/chat-error-card';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { RETRY_CHIP_CLASS } from '@/shared/ui/agent-dock/retry-chip-class';
import type { ChatT } from './chat-panel-props';
import { troubleHintKeysOf, troubleTitleKeyOf } from './trouble-hint-key';
import { useProgramOfPanel } from './talk/program-context';

const DOOR_CLASS = controlClass({ shape: 'chip', size: 'lg', tone: 'secondary' });

/** Where Agents mends what kept the conversation from opening. */
const MENDED_IN_AGENTS = new Map([
  ['no-program', AGENTS_CHAT_ADDRESS],
  ['talk-open-connector-name-taken', MCP_CONNECTORS_ADDRESS],
  ['talk-open-connector-changed', MCP_CONNECTORS_ADDRESS],
  ['talk-open-connector-secret-missing', MCP_CONNECTORS_ADDRESS],
  ['talk-open-connector-needs-claude-code', MCP_CONNECTORS_ADDRESS],
]);

interface ErrorCardProps {
  t: ChatT;
  error: string;
  trouble: ReturnType<typeof readAcpTrouble> | null;
  canChooseAnotherTool: boolean;
  failedAgain: boolean;
  begun: boolean;
  areWordsBack: boolean;
  onNewChat: () => void;
  onHereToo: () => void;
  onOpenTerminal: (() => void) | null;
  retryDisabled: boolean;
  onRetry: () => void;
}

export function ErrorCard({
  t,
  error,
  trouble,
  canChooseAnotherTool,
  failedAgain,
  begun,
  areWordsBack,
  onNewChat,
  onHereToo,
  onOpenTerminal,
  retryDisabled,
  onRetry,
}: ErrorCardProps) {
  const sentenceOf = useFailureSentence();
  const { program, name: programName } = useProgramOfPanel();
  const hintKeys = troubleHintKeysOf({ trouble, canChooseAnotherTool, program, failedAgain, begun, areWordsBack });
  const refusal = trouble?.kind === 'talkOpen' ? openRefusalOf(error) : null;
  const agentsDoor = refusal ? MENDED_IN_AGENTS.get(refusal.is === 'refused' ? refusal.code : refusal.why) : undefined;
  const refusalText = refusal === null ? null : refusal.is === 'refused' ? wordsAbout(program, sentenceOf(refusal.code, '').sentence) : t(`talk.notBegun.${refusal.why}`, { program: programName });
  const retryChip = (
    <Chip
      key="retry"
      size="lg"
      tone="accent"
      data-testid="acp-chat-error-retry"
      disabled={retryDisabled}
      onClick={onRetry}
      className={RETRY_CHIP_CLASS}
    >
      <RotateCcw size={ICON_SIZE.md} aria-hidden />
      {t('trouble.retry')}
    </Chip>
  );
  return (
    <ChatErrorCard
      testId="acp-chat-error"
      data-trouble={trouble?.kind}
      title={t(troubleTitleKeyOf({ trouble, program }), { program: programName })}
      hint={[refusalText, ...hintKeys.map((key) => t(key))].filter(Boolean).join(' ')}
    >
      <div className={CHAT_ERROR_ACTIONS_CLASS}>
        {trouble?.kind === 'talkGone' ? (
          <Chip key="new" size="lg" tone="accent" data-testid="acp-chat-error-new" onClick={onNewChat} className={RETRY_CHIP_CLASS}>{t('newChat')}</Chip>
        ) : trouble?.kind === 'talkElsewhere' ? (
          <Chip key="here-too" size="lg" tone="accent" data-testid="acp-chat-error-here-too" disabled={retryDisabled} onClick={() => { onHereToo(); onRetry(); }} className={RETRY_CHIP_CLASS}>{t('trouble.talkElsewhere.goOn')}</Chip>
        ) : retryChip}

        {agentsDoor ? <Link {...agentsDoor} data-testid="acp-chat-error-agents" className={DOOR_CLASS}>{t('trouble.talkOpen.door')}</Link> : null}
        {trouble?.kind === 'auth' && onOpenTerminal ? <OpenTerminal onPress={onOpenTerminal} /> : null}
      </div>
      <ChatErrorDetails summary={t('trouble.details')} summaryTestId="acp-chat-error-details">
        <p className={CHAT_ERROR_RAW_CLASS}>{error}</p>
      </ChatErrorDetails>
    </ChatErrorCard>
  );
}
