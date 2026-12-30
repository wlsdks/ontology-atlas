import { ArrowUp, Square } from 'lucide-react';
import type { AriaAttributes, KeyboardEvent, MouseEventHandler, RefObject } from 'react';

import { COMPOSER_MIN_ROWS } from '@/shared/lib/agent-chat/composer-growth';
import { cn } from '@/shared/lib/cn';
import { firstPress } from '@/shared/lib/first-press';
import { useCaretAfterText } from '@/shared/lib/focus-intent/caret-after-text';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { sendsMessage } from '@/shared/lib/keyboard/sends-message';
import { chatTextSize } from '@/shared/lib/preferences/text-size';

import { Chip } from '../controls/controls';
import { Textarea } from '../fields/input';
import { Tooltip } from '../hints/tooltip';
import { ICON_SIZE } from '../tokens/icon-size';
import { CHAT_SEND_BUTTON_CLASS, CHAT_SEND_WORD_CLASS } from './chat-composer-card';
import { PicturesOfBox, usePicturePaste } from './message-pictures';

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
  /** Where the caret stands in `text`; `null` while some of it is selected. */
  onCaret?: (text: string, at: number | null) => void;
  isDisabled?: boolean;
  /** It begins as one line, in the size of the words above it. */
  isLine?: boolean;
  onFocusChange?: (isFocused: boolean) => void;
  /** A key for something other than the text; `true` when it was taken. No Enter of a composition comes here. */
  takesKey?: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
  onSubmit: () => void;
  /** Of a list that this box moves in without giving up the keyboard. */
  list?: AriaAttributes;
}

const LINE_CLASS = 'block px-1.5 py-1.25 text-body-lg leading-body-lg';

/** The text of a message: the key a person chose sends it, and Enter breaks the line where it does not. */
export function ComposerText({ inputRef, mirrorRef, mirrorTestId, testId, label, placeholder, text, onWrite, onCaret, isDisabled = false, isLine = false, onFocusChange, takesKey, onSubmit, list }: ComposerTextProps) {
  useCaretAfterText(inputRef);
  const textSize = chatTextSize.use();
  const { isLost, onPaste } = usePicturePaste(onWrite);
  return (
    <div className="relative" data-message-box data-chat-text={textSize}>
      <PicturesOfBox text={text} isLost={isLost} onWrite={onWrite} />
      <Textarea
        {...list}
        ref={inputRef}
        aria-label={label}
        data-testid={testId}
        placeholder={placeholder}
        frame="bare"
        className={cn('w-full', isLine && LINE_CLASS)}
        rows={isLine ? 1 : COMPOSER_MIN_ROWS}
        value={text}
        disabled={isDisabled}
        style={{
          minHeight: isLine ? undefined : 'var(--touch-target-min)',
          transitionProperty: 'height',
          transitionDuration: 'var(--motion-base)',
          transitionTimingFunction: 'var(--motion-ease)',
        }}
        onPaste={onPaste}
        onFocus={() => onFocusChange?.(true)}
        onBlur={() => onFocusChange?.(false)}
        onChange={({ target }) => {
          onWrite(target.value);
          onCaret?.(target.value, target.selectionStart);
        }}
        onSelect={({ currentTarget: { value, selectionStart, selectionEnd } }) => onCaret?.(value, selectionStart === selectionEnd ? selectionStart : null)}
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
        className={cn('pointer-events-none invisible absolute inset-x-0 top-0 h-0 overflow-hidden', isLine && LINE_CLASS)}
      />
    </div>
  );
}

/** `hint` names the key that stops as well, where the message box takes one. */
export function ComposerStop({ label, hint, testId, isDisabled = false, onStop }: { label: string; hint?: string; testId: string; isDisabled?: boolean; onStop: MouseEventHandler<HTMLButtonElement> }) {
  return (
    <Chip size="md" tone="secondary" title={hint} data-testid={testId} disabled={isDisabled} onClick={onStop}>
      <Square size={ICON_SIZE.sm} aria-hidden />
      {label}
    </Chip>
  );
}

/** `hint` is what the pointer reads: the same as `label`, or why it cannot send now. `isWord`: it says what it does instead of a sign. */
export function ComposerSend({ label, hint, testId, isDisabled, isWord = false, onSend }: { label: string; hint: string; testId: string; isDisabled: boolean; isWord?: boolean; onSend: () => void }) {
  return (
    <Tooltip content={hint} side="top">
      <button
        type="button"
        aria-label={label}
        data-testid={testId}
        disabled={isDisabled}
        // Words set aside for the request just sent stand in the box by the second press.
        // The keyboard stays in the message box, and what is open over it for that.
        onMouseDown={(event) => event.preventDefault()}
        onClick={firstPress(onSend)}
        className={isWord ? CHAT_SEND_WORD_CLASS : CHAT_SEND_BUTTON_CLASS}
      >
        {isWord ? label : <ArrowUp size={ICON_SIZE.md} aria-hidden />}
      </button>
    </Tooltip>
  );
}
