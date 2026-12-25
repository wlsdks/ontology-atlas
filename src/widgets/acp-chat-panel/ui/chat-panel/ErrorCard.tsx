import { useState } from 'react';
import { LogIn, RotateCcw, X } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { Link } from '@/shared/ui/routing/link';
import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import type { AuthRepair, readAcpTrouble } from '@/features/acp-session';
import type { useAgentDoctor } from '@/features/acp-doctor';
import { Chip } from '@/shared/ui';
import { CHAT_ERROR_ACTIONS_CLASS, CHAT_ERROR_RAW_CLASS, ChatErrorCard, ChatErrorDetails } from '@/shared/ui/agent-dock/chat-error-card';
import { SignInWays } from '@/shared/ui/agent-dock/sign-in-ways';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { RETRY_CHIP_CLASS } from '@/shared/ui/agent-dock/retry-chip-class';
import type { ChatT } from './chat-panel-props';
import { troubleHintKeysOf, troubleTitleKeyOf } from './trouble-hint-key';
import { useSignInHolder, type ClaudeSignIn } from './use-claude-sign-in';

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
  /** Only on a Claude sign-in trouble. */
  claudeSignIn: ClaudeSignIn | null;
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
  claudeSignIn,
  retryDisabled,
  onRetry,
  showDoctor,
  doctor,
}: ErrorCardProps) {
  const [pointerOnCard, setPointerOnCard] = useState(false);
  const [focusOnCard, setFocusOnCard] = useState(false);
  const [choosingWay, setChoosingWay] = useState(false);
  const signInHolder = useSignInHolder(runtimeId, claudeSignIn !== null, pointerOnCard || focusOnCard);
  const signingIn = claudeSignIn?.running === true;
  const hintKeys = troubleHintKeysOf({ trouble, canChooseAnotherTool, authTool: authRepair.tool, signInHolder, signingIn, failedAgain, begun });
  const retryChip = (
    <Chip
      key="retry"
      size="lg"
      tone="accent"
      data-testid="acp-chat-error-retry"
      disabled={retryDisabled || signingIn || claudeSignIn?.startingAgain}
      onClick={onRetry}
      className={RETRY_CHIP_CLASS}
    >
      <RotateCcw size={ICON_SIZE.md} aria-hidden />
      {t('trouble.retry')}
    </Chip>
  );
  const signInChip = claudeSignIn ? (
    <Chip
      key="sign-in"
      size="lg"
      tone="accent"
      data-testid="acp-chat-error-sign-in"
      disabled={retryDisabled || claudeSignIn.running || doctor.scanning || choosingWay}
      onClick={() => setChoosingWay(true)}
      className={RETRY_CHIP_CLASS}
    >
      <LogIn size={ICON_SIZE.md} aria-hidden />
      {t(claudeSignIn.running && !claudeSignIn.ending ? 'doctor.signingIn' : 'trouble.auth.signIn')}
    </Chip>
  ) : null;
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
        title={t(troubleTitleKeyOf({ trouble, authTool: authRepair.tool }))}
        hint={hintKeys.map((key) => t(key)).join(' ')}
      >
        <div className={CHAT_ERROR_ACTIONS_CLASS}>
          {trouble?.kind === 'launch' ? (
            <Link
              {...AGENTS_CHAT_ADDRESS}
              data-testid="acp-chat-error-agents"
              className={controlClass({
                shape: 'chip',
                size: 'lg',
                tone: 'accent',
                hoverSurface: 'lift',
                className:
                  'shrink-0 border-[color:var(--color-indigo-a46)] bg-[color:var(--color-indigo-a16)]',
              })}
            >
              {t('trouble.launch.door')}
            </Link>
          ) : signInHolder === 'atlas' ? [signInChip, retryChip] : [retryChip, signInChip]}
          {claudeSignIn?.running ? <CancelSignIn ending={claudeSignIn.ending} onCancel={claudeSignIn.cancel} /> : null}

          {showDoctor && !signingIn ? doctor.scanButton : null}
        </div>
        {claudeSignIn && choosingWay && !signingIn ? (
          <SignInWays
            disabled={retryDisabled || doctor.scanning}
            onChoose={(way) => {
              setChoosingWay(false);
              claudeSignIn.press(way);
            }}
          />
        ) : null}
        {showDoctor && !signingIn && doctor.resetNote ? (
          <p data-testid="agent-doctor-reset-note" className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
            {doctor.resetNote}
          </p>
        ) : null}
        {claudeSignIn?.failed ? (
          <p role="status" data-testid="acp-chat-sign-in-failed" className="text-label leading-prose text-[color:var(--color-text-secondary)]">
            {t('trouble.auth.signInFailed')}
          </p>
        ) : signingIn ? (claudeSignIn.ending ? null : <SignInWaiting />) : showDoctor ? <div className="min-w-0">{doctor.result}</div> : null}
        <ChatErrorDetails summary={t('trouble.details')} summaryTestId="acp-chat-error-details">
          {trouble?.kind === 'auth' && authRepair.command ? (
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

export function CancelSignIn({ ending, onCancel }: { ending: boolean; onCancel: () => void }) {
  const t = useTranslations('agentSetup.signIn');
  return (
    <Chip
      size="lg"
      tone="default"
      hoverInk="strong"
      hoverBorder="strong"
      data-testid="acp-chat-error-cancel-sign-in"
      disabled={ending}
      onClick={onCancel}
      className="shrink-0 border-[color:var(--color-border-soft)]"
    >
      <X size={ICON_SIZE.md} aria-hidden />
      {t(ending ? 'stopping' : 'stop')}
    </Chip>
  );
}

export function SignInWaiting() {
  const t = useTranslations('agentSetup.signIn');
  return (
    <p role="status" data-testid="acp-chat-sign-in-waiting" className="text-label leading-prose text-[color:var(--color-text-secondary)]">
      {t('waiting')}
    </p>
  );
}
