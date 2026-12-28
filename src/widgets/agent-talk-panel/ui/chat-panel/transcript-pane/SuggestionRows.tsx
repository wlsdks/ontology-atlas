import { useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';

import { isPressableSuggestion, type ChatSuggestion } from '@/features/agent-talk';
import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui';
import { ASK_ROWS_CLASS, AskRow } from '@/shared/ui/agent-dock/ask-row';
import { REST_LABEL_CLASS } from '@/shared/ui/agent-dock/first-words';

import type { ChatT } from '../chat-panel-props';

const KEY_STEP: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

interface SuggestionRowsProps {
  t: ChatT;
  heading: string;
  testId: string;
  items: readonly ChatSuggestion[];
  canSend: boolean;
  onSelect: (suggestion: ChatSuggestion) => void;
  onDone: () => void;
  onEscape: () => void;
  /** Under an answer, which they stay quieter than. */
  isUnderAnswer?: boolean;
}

/**
 * Measured next steps as detached buttons: one tab stop for the group, arrow keys between choices,
 * nothing focused or pressed on arrival. A press sends; **Done for now** hides the group.
 */
export function SuggestionRows({
  t,
  heading,
  testId,
  items,
  canSend,
  onSelect,
  onDone,
  onEscape,
  isUnderAnswer = false,
}: SuggestionRowsProps) {
  const headingId = useId();
  const choices = items.filter(isPressableSuggestion);
  const [activeIndex, setActiveIndex] = useState(0);
  const buttonsRef = useRef<Array<HTMLButtonElement | null>>([]);
  // Every choice plus Done for now; an index past the end after the list shrinks falls back to the first.
  const stopCount = choices.length + 1;
  const tabStop = activeIndex < stopCount ? activeIndex : 0;

  if (choices.length === 0) {
    return items.length > 0 ? (
      <div className="grid gap-1.5" data-testid={testId}>
        <p
          data-testid="talk-nothing-left"
          className="text-label leading-label text-[color:var(--color-text-tertiary)]"
        >
          {t(items[0]?.kind === 'nothingCounted' ? 'suggest.nothingCounted' : 'suggest.nothingLeft')}
        </p>
      </div>
    ) : null;
  }

  const enabled = (suggestion: ChatSuggestion) => canSend || suggestion.kind === 'connectSource';
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onEscape();
      return;
    }
    const step = KEY_STEP[event.key];
    let next: number | null = null;
    if (step !== undefined) next = (tabStop + step + stopCount) % stopCount;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = stopCount - 1;
    if (next === null) return;
    event.preventDefault();
    setActiveIndex(next);
    buttonsRef.current[next]?.focus();
  };

  return (
    <div data-testid={testId}>
      <p id={headingId} className={isUnderAnswer ? 'sr-only' : REST_LABEL_CLASS}>{heading}</p>
      <div
        role="group"
        aria-labelledby={headingId}
        data-testid="talk-next-steps"
        className={isUnderAnswer ? 'flex flex-wrap items-center gap-2' : 'flex flex-col gap-1'}
        onKeyDown={onKeyDown}
      >
        <div className={isUnderAnswer ? 'contents' : ASK_ROWS_CLASS}>
          {choices.map((suggestion, index) => {
            const label = t(`suggest.${suggestion.kind}.label`, suggestion.params);
            const because = t(`suggest.${suggestion.kind}.because`, suggestion.params);
            return (
              <AskRow
                key={suggestion.kind}
                ref={(node) => {
                  buttonsRef.current[index] = node;
                }}
                tabIndex={index === tabStop ? 0 : -1}
                disabled={!enabled(suggestion)}
                data-testid={`talk-suggestion-${suggestion.kind}`}
                onFocus={() => setActiveIndex(index)}
                onAsk={() => onSelect(suggestion)}
                words={label}
                isAlone={isUnderAnswer}
                more={because}
              />
            );
          })}
        </div>
        <button
          ref={(node) => {
            buttonsRef.current[choices.length] = node;
          }}
          type="button"
          tabIndex={choices.length === tabStop ? 0 : -1}
          data-testid="talk-next-steps-done"
          className={cn(
            controlClass({ shape: 'link', size: 'md', tone: 'default', hoverInk: 'strong' }),
            'motion-stagger-fade px-2', isUnderAnswer ? 'h-8' : 'self-start',
          )}
          style={{ '--motion-stagger-index': choices.length * 2 } as CSSProperties}
          onFocus={() => setActiveIndex(choices.length)}
          onClick={onDone}
        >
          {t('suggest.done')}
        </button>
      </div>
    </div>
  );
}

export function StartingSuggestionPreview({ heading, items, labelFor }: {
  heading: string;
  items: readonly ChatSuggestion[];
  labelFor: (suggestion: ChatSuggestion) => string;
}) {
  const choices = items.filter(isPressableSuggestion);
  if (choices.length === 0) return null;
  return (
    <div className="grid w-full gap-2 border-t border-[color:var(--color-divider)] pt-4 text-center" data-testid="talk-starting-suggestions">
      <p className="text-caption leading-caption text-[color:var(--color-text-tertiary)]">{heading}</p>
      <ul className="grid gap-2">
        {choices.map((suggestion) => (
          <li
            key={suggestion.kind}
            data-testid={`talk-starting-suggestion-${suggestion.kind}`}
            className="text-balance text-label leading-label text-[color:var(--color-text-tertiary)]"
          >
            {labelFor(suggestion)}
          </li>
        ))}
      </ul>
    </div>
  );
}
