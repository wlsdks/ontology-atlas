import { useEffect, useRef, type KeyboardEvent, type Ref } from 'react';

import { cn } from '@/shared/lib/cn';
import { commandKey, holdsCommandKey, isApplePlatform } from '@/shared/lib/keyboard/command-key';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';

/** The key that sends an answer, for the button that does the same: `mark` to print, `aria` for `aria-keyshortcuts`. */
export const answerSendKey = () => ({ mark: `${commandKey()}↵`, aria: isApplePlatform() ? 'Meta+Enter' : 'Control+Enter' });

export interface AnswerFieldProps {
  value: string;
  onChange: (text: string) => void;
  onSend: () => void;
  /** The cursor came into the field. */
  onEnter?: () => void;
  /** Escape: where the focus goes. Without it the field only gives the focus up. */
  onLeave?: () => void;
  canSend: boolean;
  label: string;
  placeholder: string;
  size: 'page' | 'review';
  focusOnMount?: boolean;
  /** Keeps the words readable and selectable, and takes no more. */
  disabled?: boolean;
  /** The id of what a screen reader reads with the field, such as the planned change. */
  describedBy?: string;
  /** The text area, for a screen that moves the cursor into it. */
  ref?: Ref<HTMLTextAreaElement>;
}

const HEIGHT = { page: 'min-h-22 max-h-48', review: 'min-h-19 max-h-48' } as const;
/** Shared by the text area and the copy that measures it, so both wrap alike. */
const TEXT = {
  page: 'px-3.5 py-3 text-body-lg leading-body-lg',
  review: 'px-3 py-2.5 text-body leading-body',
} as const;
const SURFACE = { page: 'bg-[color:var(--color-canvas)]', review: 'bg-[color:var(--color-overlay-1)]' } as const;

const onlyCommand = (event: KeyboardEvent) => holdsCommandKey(event) && event.metaKey !== event.ctrlKey && !event.altKey && !event.shiftKey;

/**
 * Where a person answers a document's question. It grows with its text, and with the column it stands
 * in when that is a flex column, up to 192px, then scrolls.
 */
export function AnswerField({
  value, onChange, onSend, onEnter, onLeave, canSend, label, placeholder, size, focusOnMount = false, disabled = false, describedBy, ref,
}: AnswerFieldProps) {
  const field = useRef<HTMLTextAreaElement | null>(null);
  // An Enter still held from the row that opened the field breaks no line in the answer.
  const enterPressedHere = useRef(false);

  useEffect(() => {
    const element = field.current;
    if (!focusOnMount || !element) return;
    element.focus({ preventScroll: true });
    element.setSelectionRange(element.value.length, element.value.length);
  }, [focusOnMount]);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (isImeComposing(event)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (onLeave) onLeave();
      else event.currentTarget.blur();
      return;
    }
    if (event.key !== 'Enter') return;
    if (!event.repeat) enterPressedHere.current = true;
    if (holdsCommandKey(event)) {
      event.preventDefault();
      if (onlyCommand(event) && !event.repeat && canSend && !disabled) onSend();
    } else if (event.repeat && !enterPressedHere.current) event.preventDefault();
  };

  return (
    <div className={cn('grid grow grid-cols-1', HEIGHT[size])}>
      <div aria-hidden className={cn('invisible col-start-1 row-start-1 max-h-48 overflow-hidden whitespace-pre-wrap break-words border', TEXT[size])}>
        {`${value || placeholder}\u200b`}
      </div>
      <textarea
        ref={(element) => {
          field.current = element;
          if (typeof ref === 'function') return ref(element);
          if (ref) ref.current = element;
        }}
        data-testid="answer-field"
        aria-label={label}
        aria-describedby={describedBy}
        placeholder={placeholder}
        value={value}
        readOnly={disabled}
        onChange={(event) => onChange(event.target.value)}
        onFocus={onEnter}
        onKeyDown={onKeyDown}
        onBlur={() => {
          enterPressedHere.current = false;
        }}
        className={cn(
          'col-start-1 row-start-1 h-full w-full resize-none overflow-y-auto whitespace-pre-wrap break-words rounded-card border text-[color:var(--color-text-primary)] transition-colors duration-[var(--motion-fast)] placeholder:text-[color:var(--color-text-quaternary)] focus-visible:border-[color:var(--color-indigo-focus-ring)] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
          TEXT[size],
          disabled ? 'border-transparent bg-[color:var(--color-overlay-1)]' : cn('border-[color:var(--color-border-strong)]', SURFACE[size]),
        )}
      />
    </div>
  );
}
