import { useState } from 'react';
import { RotateCcw } from 'lucide-react';

import { wordsAbout } from '@/shared/lib/agent-chat/talk/talk-program';
import { Link } from '@/shared/ui/routing/link';
import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { openRefusalOf, type AuthRepair, type readAcpTrouble } from '@/features/acp-session';
import { OpenTerminal } from '@/features/talk-box';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import type { useAgentDoctor } from '@/features/acp-doctor';
import { Chip } from '@/shared/ui';
import { CHAT_ERROR_ACTIONS_CLASS, CHAT_ERROR_RAW_CLASS, ChatErrorCard, ChatErrorDetails } from '@/shared/ui/agent-dock/chat-error-card';
import { ConnectInAgents } from '@/shared/ui/agent-dock/connect-in-agents';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { RETRY_CHIP_CLASS } from '@/shared/ui/agent-dock/retry-chip-class';
import type { ChatT } from './chat-panel-props';
import { troubleHintKeysOf, troubleTitleKeyOf } from './trouble-hint-key';
import { useSignInHolder } from './use-sign-in-elsewhere';
import { useProgramOfPanel } from './talk/program-context';

const DOOR_CLASS = controlClass({
  shape: 'chip',
  size: 'lg',
  tone: 'accent',
  hoverSurface: 'lift',
  className: 'shrink-0 border-[color:var(--color-indigo-a46)] bg-[color:var(--color-indigo-a16)]',
});

interface ErrorCardProps {
  t: ChatT;
  error: string;
  diagnostics: readonly string[];
  trouble: ReturnType<typeof readAcpTrouble> | null;
  runtimeId: string;
  authRepair: AuthRepair;
  canChooseAnotherTool: boolean;
  failedAgain: boolean;
  begun: boolean;
  /** What a conversation in the terminal offers beside Try again; `null` for any other. */
  talk?: { areWordsBack: boolean; onNewChat: () => void; onHereToo: () => void; onOpenTerminal: (() => void) | null } | null;
  retryDisabled: boolean;
  onRetry: () => void;
  showDoctor: boolean;
  doctor: ReturnType<typeof useAgentDoctor>;
}

export function ErrorCard({
  t,
  error,
  diagnostics,
  trouble,
  runtimeId,
  authRepair,
  canChooseAnotherTool,
  failedAgain,
  begun,
  talk = null,
  retryDisabled,
  onRetry,
  showDoctor,
  doctor,
}: ErrorCardProps) {
  const [pointerOnCard, setPointerOnCard] = useState(false);
  const [focusOnCard, setFocusOnCard] = useState(false);
  const sentenceOf = useFailureSentence();
  const { program, name: programName } = useProgramOfPanel();
  const claudeSignsIn = talk === null && trouble?.kind === 'auth' && authRepair.tool === 'claude';
  const signInHolder = useSignInHolder(runtimeId, claudeSignsIn, pointerOnCard || focusOnCard);
  const hintKeys = troubleHintKeysOf({ trouble, canChooseAnotherTool, authTool: authRepair.tool, signInHolder, failedAgain, begun, isInTerminal: talk !== null, areWordsBack: talk?.areWordsBack });
  const refusal = trouble?.kind === 'talkOpen' ? openRefusalOf(error) : null;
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
  const door = claudeSignsIn ? <ConnectInAgents key="door" runtimeId={runtimeId} className={DOOR_CLASS} /> : null;
  return (
    <div
      onPointerEnter={() => setPointerOnCard(true)}
      onPointerLeave={() => setPointerOnCard(false)}
      onFocus={() => setFocusOnCard(true)}
      onBlur={() => setFocusOnCard(false)}
    >
      <ChatErrorCard
        testId="acp-chat-error"
        data-trouble={trouble?.kind}
        title={t(troubleTitleKeyOf({ trouble, authTool: authRepair.tool }), { program: programName })}
        hint={[refusalText, ...hintKeys.map((key) => t(key))].filter(Boolean).join(' ')}
      >
        <div className={CHAT_ERROR_ACTIONS_CLASS}>
          {trouble?.kind === 'launch' ? (
            <Link
              {...AGENTS_CHAT_ADDRESS}
              data-testid="acp-chat-error-agents"
              className={DOOR_CLASS}
            >
              {t('trouble.launch.door')}
            </Link>
          ) : trouble?.kind === 'talkGone' && talk ? (
            <Chip key="new" size="lg" tone="accent" data-testid="acp-chat-error-new" onClick={talk.onNewChat} className={RETRY_CHIP_CLASS}>{t('newChat')}</Chip>
          ) : trouble?.kind === 'talkElsewhere' && talk ? (
            <Chip key="here-too" size="lg" tone="accent" data-testid="acp-chat-error-here-too" disabled={retryDisabled} onClick={() => { talk.onHereToo(); onRetry(); }} className={RETRY_CHIP_CLASS}>{t('trouble.talkElsewhere.goOn')}</Chip>
          ) : signInHolder === 'atlas' ? [door, retryChip] : [retryChip, door]}

          {trouble?.kind === 'auth' && talk?.onOpenTerminal ? <OpenTerminal onPress={talk.onOpenTerminal} /> : null}
          {showDoctor ? doctor.scanButton : null}
        </div>
        {showDoctor && doctor.resetNote ? (
          <p data-testid="agent-doctor-reset-note" className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
            {doctor.resetNote}
          </p>
        ) : null}
        {showDoctor ? <div className="min-w-0">{doctor.result}</div> : null}
        <ChatErrorDetails summary={t('trouble.details')} summaryTestId="acp-chat-error-details">
          {talk === null && trouble?.kind === 'auth' && authRepair.command ? (
            <p
              data-testid="acp-chat-auth-repair"
              className="mt-1.5 whitespace-pre-wrap break-all rounded-chip bg-[color:var(--color-overlay-1)] px-2 py-1.5 font-mono text-caption leading-caption text-[color:var(--color-text-tertiary)]"
            >
              {authRepair.command}
            </p>
          ) : null}
          <p className={CHAT_ERROR_RAW_CLASS}>{error}</p>
          {diagnostics.length > 0 ? (
            <>
              <p className="mt-2 text-caption leading-caption text-[color:var(--color-text-quaternary)]">
                {t('trouble.diagnosticsLabel')}
              </p>
              <p className="mt-1 whitespace-pre-wrap break-all font-mono text-caption leading-caption text-[color:var(--color-text-quaternary)]">
                {diagnostics.join('\n')}
              </p>
            </>
          ) : null}
        </ChatErrorDetails>
      </ChatErrorCard>
    </div>
  );
}
