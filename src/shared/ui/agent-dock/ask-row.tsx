import type { ComponentProps } from 'react';
import { ArrowUp } from 'lucide-react';

import { firstPress } from '@/shared/lib/first-press';

import { cn } from '@/shared/lib/cn';

import { CHAT_STEP_PRESS_CLASS } from './chat-tool-row';
import { CONTROL_DISABLED_CLASS, controlClass } from '../control-class';
import { ICON_SIZE } from '../tokens/icon-size';

/** The body that holds the rows. */
export const ASK_ROWS_CLASS = 'flex flex-col divide-y divide-[color:var(--color-border-soft)] overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)]';

/** One request the person can give with a press: a row of its body at rest, a button alone under an answer. */
export function AskRow({ words, more = null, isAlone = false, onAsk, ...button }: {
  words: string;
  /** Why it is offered: on hover, and for whoever hears the row. */
  more?: string | null;
  isAlone?: boolean;
  onAsk: () => void;
} & Omit<ComponentProps<'button'>, 'type' | 'children' | 'onClick' | 'title' | 'className'>) {
  return (
    <button
      type="button"
      {...button}
      title={more === null ? undefined : `${words}\n${more}`}
      onClick={firstPress(onAsk)}
      className={isAlone
        ? controlClass({ shape: 'chip', size: 'lg', tone: 'secondary', hoverInk: 'strong', className: 'max-w-full bg-[color:var(--color-elevated)] text-body leading-body' })
        : cn(CHAT_STEP_PRESS_CLASS, CONTROL_DISABLED_CLASS, 'flex h-10 w-full items-center gap-2 px-3 text-left text-body leading-body text-[color:var(--color-text-primary)]')}
    >
      <span className="min-w-0 flex-1 truncate">{words}</span>
      {isAlone ? null : <ArrowUp size={ICON_SIZE.sm} aria-hidden className="shrink-0 text-[color:var(--color-text-tertiary)]" />}
      {more === null ? null : <span className="sr-only">{more}</span>}
    </button>
  );
}
