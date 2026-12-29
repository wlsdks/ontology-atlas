import { useEffect, useRef, type KeyboardEvent, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { watchDroppedFiles } from '@/features/terminal';
import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { Textarea } from '@/shared/ui';
import { focusMessageField } from '@/shared/ui/agent-dock/focus-message-field';
import { PicturesOfBox, usePicturePaste } from '@/shared/ui/agent-dock/message-pictures';

const MOST_LINES = 6;

export interface RequestFieldProps {
  field: RefObject<HTMLTextAreaElement | null>;
  text: string;
  isLocked: boolean;
  /** No agent reads it, so it stands back. */
  isUnread: boolean;
  onWrite: (text: string) => void;
  onEnter: () => void;
}

/** Where a person says what the agent should do. Return makes the worktree; a file that is dropped is written as its path, and a pasted picture stands above the words. */
export function RequestField({ field, text, isLocked, isUnread, onWrite, onEnter }: RequestFieldProps) {
  const t = useTranslations('workStatus.startWork');
  const well = useRef<HTMLDivElement>(null);
  const latest = useRef(onWrite);
  useEffect(() => {
    latest.current = onWrite;
  });
  useEffect(() => {
    if (!well.current) return;
    return watchDroppedFiles(well.current, {
      over: (isOver) => well.current?.toggleAttribute('data-file-over', isOver),
      drop: (paths) => {
        const element = field.current;
        if (!element || element.readOnly) return;
        const { value, selectionStart, selectionEnd } = element;
        const before = value.slice(0, selectionStart);
        latest.current(`${before}${before === '' || /\s$/.test(before) ? '' : ' '}${paths}${value.slice(selectionEnd)}`);
        element.focus({ preventScroll: true });
      },
    });
  }, [field]);
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || isImeComposing(event)) return;
    event.preventDefault();
    if (!event.repeat) onEnter();
  };
  // A picture is kept in a moment, in which the text may have been locked.
  const writeUnlocked = (next: string) => {
    if (!field.current?.readOnly) latest.current(next);
  };
  const { isLost, onPaste } = usePicturePaste(writeUnlocked);
  return (
    <div
      ref={well}
      data-message-box
      onMouseDown={focusMessageField}
      className="min-h-21 cursor-text rounded-t-panel px-4.5 pb-2 pt-4 transition-colors data-[file-over]:bg-[color:var(--color-overlay-3)]"
    >
      <PicturesOfBox text={text} isLost={isLost} onWrite={writeUnlocked} />
      <Textarea
        ref={field}
        aria-label={t('say')}
        placeholder={t('say')}
        // An agent gets the sentence as it was typed: a quote or two dashes the system rewrote are other characters to it.
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="off"
        data-testid="work-box-text"
        frame="bare"
        autoGrow
        rows={2}
        maxRows={MOST_LINES}
        value={text}
        readOnly={isLocked}
        onChange={(event) => onWrite(event.target.value)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        className={cn('[&_textarea]:text-title [&_textarea]:leading-title', isUnread && '[&_textarea]:text-[color:var(--color-text-secondary)]')}
      />
    </div>
  );
}
