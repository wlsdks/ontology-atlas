import { RotateCcw } from 'lucide-react';

import { Link } from '@/shared/ui/routing/link';
import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import type { readAcpTrouble } from '@/features/acp-session';
import type { useAgentDoctor } from '@/features/acp-doctor';
import { Chip } from '@/shared/ui';
import { CHAT_ERROR_ACTIONS_CLASS, CHAT_ERROR_RAW_CLASS, ChatErrorCard, ChatErrorDetails } from '@/shared/ui/agent-dock/chat-error-card';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { RETRY_CHIP_CLASS } from './chat-panel-class-names';
import type { ChatT } from './chat-panel-props';

interface ErrorCardProps {
  t: ChatT;
  error: string;
  diagnostics: readonly string[];
  trouble: ReturnType<typeof readAcpTrouble> | null;
  troubleHintKey: string;
  /** The repair for the session's own tool; `null` when the tool is unknown and no command would help. */
  authRepairCommand: string | null;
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
  troubleHintKey,
  authRepairCommand,
  retryDisabled,
  onRetry,
  showDoctor,
  doctor,
}: ErrorCardProps) {
  return (
    <ChatErrorCard
      testId="acp-chat-error"
      data-trouble={trouble?.kind}
      title={t(`trouble.${trouble?.kind ?? 'unknown'}.title`)}
      hint={t(troubleHintKey)}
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
        ) : (
          <Chip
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
        )}

        {showDoctor ? doctor.scanButton : null}
      </div>
      {showDoctor && doctor.resetNote ? (
        <p data-testid="agent-doctor-reset-note" className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
          {doctor.resetNote}
        </p>
      ) : null}
      {showDoctor ? <div className="min-w-0">{doctor.result}</div> : null}
      <ChatErrorDetails summary={t('trouble.details')} summaryTestId="acp-chat-error-details">
        {trouble?.kind === 'auth' && authRepairCommand ? (
          <p
            data-testid="acp-chat-auth-repair"
            className="mt-1.5 whitespace-pre-wrap break-all rounded-chip bg-[color:var(--color-overlay-1)] px-2 py-1.5 font-mono text-caption leading-caption text-[color:var(--color-text-tertiary)]"
          >
            {authRepairCommand}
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
  );
}
