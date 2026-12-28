import { useEffect } from 'react';
import { RotateCcw } from 'lucide-react';

import { wordsAbout } from '@/shared/lib/agent-chat/talk/talk-program';
import { openRefusalOf, useAnsweringAccount, type readTalkTrouble } from '@/features/agent-talk';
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

/** Before why it did not open on its account, of which Agents mends each. */
const OF_THE_ACCOUNT = 'talk-open-account-';

/** Nothing broke: the person can put these right. */
const MENDABLE: ReadonlySet<string> = new Set(['auth', 'limit', 'model', 'talkElsewhere']);

interface ErrorCardProps {
  t: ChatT;
  error: string;
  trouble: ReturnType<typeof readTalkTrouble> | null;
  folder: string | null;
  fix: string | null;
  /** The conversation it is of, by its id. */
  opened: string | null;
  canChooseAnotherTool: boolean;
  failedAgain: boolean;
  begun: boolean;
  areWordsBack: boolean;
  onNewChat: () => void;
  onHereToo: () => void;
  onOpenTerminal: (() => void) | null;
  /** The account's other models, once its program told them. */
  models: readonly { id: string; name: string }[];
  onChooseModel: (id: string) => void;
  retryDisabled: boolean;
  onRetry: () => void;
}

export function ErrorCard({
  t,
  error,
  trouble,
  folder,
  fix,
  opened,
  canChooseAnotherTool,
  failedAgain,
  begun,
  areWordsBack,
  onNewChat,
  onHereToo,
  onOpenTerminal,
  models,
  onChooseModel,
  retryDisabled,
  onRetry,
}: ErrorCardProps) {
  const sentenceOf = useFailureSentence();
  const { program, name: programName } = useProgramOfPanel();
  const picksModel = trouble?.kind === 'model' && models.length > 0;
  const hintKeys = picksModel ? ['trouble.model.pick'] : troubleHintKeysOf({ trouble, canChooseAnotherTool, program, failedAgain, begun, areWordsBack });
  const refusal = trouble?.kind === 'talkOpen' ? openRefusalOf(error) : null;
  const why = refusal && (refusal.is === 'refused' ? refusal.code : refusal.why);
  const isOfTheAccount = why?.startsWith(OF_THE_ACCOUNT) === true;
  const agentsDoor = why === null ? undefined : isOfTheAccount ? AGENTS_CHAT_ADDRESS : MENDED_IN_AGENTS.get(why);
  const { name: account, ask: askAccount } = useAnsweringAccount();
  useEffect(() => {
    if (isOfTheAccount && folder !== null) askAccount({ folder, fix }, opened);
  }, [askAccount, error, fix, folder, isOfTheAccount, opened]);
  const refusalText = refusal === null ? null : refusal.is === 'refused' ? wordsAbout(program, sentenceOf(refusal.code, '').sentence) : t(`talk.notBegun.${refusal.why}`, { program: programName });
  const retryChip = (
    <Chip
      key="retry"
      size="lg"
      tone="accent"
      data-testid="talk-error-retry"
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
      testId="talk-error"
      data-trouble={trouble?.kind}
      isMendable={trouble !== null && MENDABLE.has(trouble.kind)}
      title={t(troubleTitleKeyOf({ trouble, program }), { program: programName })}
      hint={[refusalText, ...hintKeys.map((key) => t(key)), isOfTheAccount && account !== null ? t('trouble.talkOpen.account', { account }) : null].filter(Boolean).join(' ')}
    >
      <div className={CHAT_ERROR_ACTIONS_CLASS}>
        {trouble?.kind === 'talkGone' ? (
          <Chip key="new" size="lg" tone="accent" data-testid="talk-error-new" onClick={onNewChat} className={RETRY_CHIP_CLASS}>{t('newChat')}</Chip>
        ) : trouble?.kind === 'talkElsewhere' ? (
          <Chip key="here-too" size="lg" tone="accent" data-testid="talk-error-here-too" disabled={retryDisabled} onClick={() => { onHereToo(); onRetry(); }} className={RETRY_CHIP_CLASS}>{t('trouble.talkElsewhere.goOn')}</Chip>
        ) : picksModel ? models.map(({ id, name }) => (
          <Chip key={id} size="lg" tone="strong" data-testid="talk-error-model" disabled={retryDisabled} onClick={() => onChooseModel(id)}>{name}</Chip>
        )) : retryChip}

        {agentsDoor ? <Link {...agentsDoor} data-testid="talk-error-agents" className={DOOR_CLASS}>{t('trouble.talkOpen.door')}</Link> : null}
        {trouble?.kind === 'auth' && onOpenTerminal ? <OpenTerminal onPress={onOpenTerminal} /> : null}
      </div>
      <ChatErrorDetails summary={t('trouble.details')} summaryTestId="talk-error-details">
        <p className={CHAT_ERROR_RAW_CLASS}>{error}</p>
      </ChatErrorDetails>
    </ChatErrorCard>
  );
}
