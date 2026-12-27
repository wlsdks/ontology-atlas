import { ArrowUp, Square } from 'lucide-react';
import type { KeyboardEvent, MouseEventHandler, ReactNode, RefObject } from 'react';

import { COMPOSER_MIN_ROWS } from '@/shared/lib/agent-chat/composer-growth';
import { firstPress } from '@/shared/lib/first-press';
import { useCaretAfterText } from '@/shared/lib/focus-intent/caret-after-text';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { sendsMessage } from '@/shared/lib/keyboard/sends-message';
import { chatTextSize } from '@/shared/lib/preferences/text-size';

import { badgeClass } from '../badge-class';
import { Chip } from '../controls/controls';
import { Textarea } from '../fields/input';
import { Tooltip } from '../hints/tooltip';
import { ICON_SIZE } from '../tokens/icon-size';
import { CHAT_SEND_BUTTON_CLASS } from './chat-composer-card';

/** What the keys do, at the box's upper right for as long as nothing is written in it. */
export function ComposerHint({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <span
      data-testid={testId}
      className={badgeClass({
        shape: 'micro',
        className: 'pointer-events-none absolute right-3 top-3 bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-quaternary)]',
      })}
    >
      {children}
    </span>
  );
}

export interface ComposerTextProps {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** Measures the text for `useComposerSizing`. */
  mirrorRef: RefObject<HTMLTextAreaElement | null>;
  mirrorTestId: string;
  testId?: string;
  label: string;
  placeholder: string;
  text: string;
  onWrite: (text: string) => void;
  isDisabled?: boolean;
  isFocused: boolean;
  onFocusChange: (isFocused: boolean) => void;
  /** A key for something other than the text; `true` when it was taken. No Enter of a composition comes here. */
  takesKey?: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
  onSubmit: () => void;
}

/** The text of a message: the key a person chose sends it, and Enter breaks the line where it does not. */
export function ComposerText({ inputRef, mirrorRef, mirrorTestId, testId, label, placeholder, text, onWrite, isDisabled = false, isFocused, onFocusChange, takesKey, onSubmit }: ComposerTextProps) {
  useCaretAfterText(inputRef);
  const textSize = chatTextSize.use();
  return (
    <div className="relative" data-message-box data-chat-text={textSize}>
      <Textarea
        ref={inputRef}
        aria-label={label}
        data-testid={testId}
        placeholder={isFocused && text.length === 0 ? '' : placeholder}
        frame="bare"
        className="w-full"
        rows={COMPOSER_MIN_ROWS}
        value={text}
        disabled={isDisabled}
        style={{
          minHeight: 'var(--touch-target-min)',
          transitionProperty: 'height',
          transitionDuration: 'var(--motion-base)',
          transitionTimingFunction: 'var(--motion-ease)',
        }}
        onFocus={() => onFocusChange(true)}
        onBlur={() => onFocusChange(false)}
        onChange={(event) => onWrite(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && isImeComposing(event)) return;
          if (takesKey?.(event)) return;
          if (event.key === 'Escape') {
            // With text here the key is claimed: the hosts' close handlers stand down on defaultPrevented.
            if (text.trim().length > 0) event.preventDefault();
            return;
          }
          if (!sendsMessage(event)) return;
          event.preventDefault();
          if (!event.repeat) onSubmit();
        }}
      />
      <Textarea
        ref={mirrorRef}
        aria-hidden
        tabIndex={-1}
        readOnly
        aria-label={label}
        frame="bare"
        rows={1}
        data-testid={mirrorTestId}
        className="pointer-events-none invisible absolute inset-x-0 top-0 h-0 overflow-hidden"
      />
    </div>
  );
}

export function ComposerStop({ label, testId, isDisabled = false, onStop }: { label: string; testId: string; isDisabled?: boolean; onStop: MouseEventHandler<HTMLButtonElement> }) {
  return (
    <Chip size="md" tone="secondary" data-testid={testId} disabled={isDisabled} onClick={onStop}>
      <Square size={ICON_SIZE.sm} aria-hidden />
      {label}
    </Chip>
  );
}

/** `hint` is what the pointer reads: the same as `label`, or why it cannot send now. */
export function ComposerSend({ label, hint, testId, isDisabled, onSend }: { label: string; hint: string; testId: string; isDisabled: boolean; onSend: () => void }) {
  return (
    <Tooltip content={hint} side="top">
      <button
        type="button"
        aria-label={label}
        data-testid={testId}
        disabled={isDisabled}
        // Words set aside for the request just sent stand in the box by the second press.
        onClick={firstPress(onSend)}
        className={CHAT_SEND_BUTTON_CLASS}
      >
        <ArrowUp size={ICON_SIZE.md} aria-hidden />
      </button>
    </Tooltip>
  );
}
