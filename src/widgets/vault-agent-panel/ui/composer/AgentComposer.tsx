import type { ReactNode, RefObject } from 'react';
import { ArrowUp, Square } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { elapsedParts } from '@/shared/lib/agent-activity/elapsed';
import { COMPOSER_MIN_ROWS } from '@/shared/lib/agent-chat/composer-growth';
import { useCaretAfterText } from '@/shared/lib/focus-intent/caret-after-text';
import { WorkingText } from '@/shared/ui/agent-dock/working-text';
import { firstPress } from '@/shared/lib/first-press';
import { sendsMessage } from '@/shared/lib/keyboard/sends-message';
import { chatTextSize } from '@/shared/lib/preferences/text-size';
import { Chip, Textarea } from '@/shared/ui';
import { CHAT_COMPOSER_CARD_CLASS, CHAT_SEND_BUTTON_CLASS } from '@/shared/ui/agent-dock/chat-composer-card';
import { focusMessageField } from '@/shared/ui/agent-dock/focus-message-field';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/**
 * The composer card the coding-agent dock uses: the box, then a footer with who answers, what the
 * turn is doing, Stop while it runs and the round Send. Enter sends, Shift+Enter breaks the line,
 * and an IME still composing never sends. The box grows through the mirror (`useComposerGrowth`).
 */
export function AgentComposer({
  inputRef,
  mirrorRef,
  draft,
  onDraftChange,
  aside = null,
  hidesTop,
  onHidesTopChange,
  subject,
  seat,
  status,
  elapsedSeconds,
  running,
  canSend,
  onSubmit,
  onStop,
  onEnter,
}: {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  mirrorRef: RefObject<HTMLTextAreaElement | null>;
  draft: string;
  onDraftChange: (text: string) => void;
  /** Above the box: the person's words that wait beside a request the app put in it. */
  aside?: ReactNode;
  hidesTop: boolean;
  onHidesTopChange: (hidesTop: boolean) => void;
  /** The concept the question is about, named in the placeholder. */
  subject: string | null;
  /** The provider's name or a local model's, or the picker of who answers when there is a choice. */
  seat: ReactNode;
  status: 'thinking' | 'stopped' | null;
  elapsedSeconds: number | null;
  running: boolean;
  canSend: boolean;
  onSubmit: () => void;
  onStop: () => void;
  /** The cursor comes into the box. */
  onEnter?: () => void;
}) {
  const tChat = useTranslations('agentTalk');
  useCaretAfterText(inputRef);
  const textSize = chatTextSize.use();
  const elapsedLabel = (elapsed: number) => {
    const { hours, minutes, seconds } = elapsedParts(elapsed * 1000);
    if (hours > 0) return tChat('elapsedHours', { hours, minutes });
    if (minutes > 0) return tChat('elapsedMinutes', { minutes, seconds });
    return tChat('elapsedSeconds', { seconds });
  };
  return (
    <div data-testid="vault-agent-composer" onMouseDown={focusMessageField} className={CHAT_COMPOSER_CARD_CLASS}>
      {aside}
      <div className="relative" data-message-box data-chat-text={textSize}>
        <Textarea
          ref={inputRef}
          data-testid="vault-agent-input"
          data-composer-hides-top={hidesTop ? 'true' : 'false'}
          aria-label={tChat('composerLabel')}
          placeholder={subject ? tChat('composerPlaceholderSubject', { subject }) : tChat('composerPlaceholder')}
          frame="bare"
          className="w-full"
          rows={COMPOSER_MIN_ROWS}
          value={draft}
          disabled={running}
          onFocus={onEnter}
          onScroll={(event) => {
            const input = event.currentTarget;
            onHidesTopChange(input.scrollHeight > input.clientHeight && input.scrollTop > 0);
          }}
          style={{
            minHeight: 'var(--touch-target-min)',
            transitionProperty: 'height',
            transitionDuration: 'var(--motion-base)',
            transitionTimingFunction: 'var(--motion-ease)',
            // Only a top actually clipped at the cap is faded.
            maskImage: hidesTop ? 'linear-gradient(to bottom, transparent 0, #000 var(--leading-body))' : undefined,
          }}
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (sendsMessage(event)) {
              event.preventDefault();
              if (!event.repeat) onSubmit();
            }
          }}
        />
        <Textarea
          ref={mirrorRef}
          aria-hidden
          tabIndex={-1}
          readOnly
          aria-label={tChat('composerLabel')}
          frame="bare"
          rows={1}
          data-testid="vault-agent-input-mirror"
          className="pointer-events-none invisible absolute inset-x-0 top-0 h-0 overflow-hidden"
        />
      </div>
      <div data-testid="vault-agent-footer" className="mt-2 flex min-w-0 items-center gap-1">
        {typeof seat === 'string' ? (
          <span data-testid="vault-agent-seat" className="min-w-0 flex-1 text-pretty text-label leading-label text-[color:var(--color-text-tertiary)] [word-break:keep-all] [overflow-wrap:anywhere]">
            {seat}
          </span>
        ) : (
          <span data-testid="vault-agent-seat" className="-m-0.5 flex min-w-0 flex-1 items-center overflow-hidden p-0.5">
            {seat}
          </span>
        )}
        {status ? (
          <WorkingText
            data-testid="vault-agent-status"
            aria-live="polite"
            className="min-w-0 truncate text-label leading-label tabular-nums text-[color:var(--color-text-quaternary)]"
            working={status === 'thinking'}
            words={[tChat(`status.${status}`), status === 'thinking' && elapsedSeconds !== null ? elapsedLabel(elapsedSeconds) : null].filter(Boolean).join(' · ')}
          />
        ) : null}
        {running ? (
          <Chip size="md" tone="secondary" data-testid="vault-agent-stop" onClick={onStop}>
            <Square size={ICON_SIZE.sm} aria-hidden />
            {tChat('stop')}
          </Chip>
        ) : null}
        <button
          type="button"
          aria-label={tChat('send')}
          data-testid="vault-agent-send"
          disabled={!canSend}
          onClick={firstPress(onSubmit)}
          className={CHAT_SEND_BUTTON_CLASS}
        >
          <ArrowUp size={ICON_SIZE.md} aria-hidden />
        </button>
      </div>
    </div>
  );
}
