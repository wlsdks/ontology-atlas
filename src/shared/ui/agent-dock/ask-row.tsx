import type { ComponentProps } from 'react';
import { CornerDownRight } from 'lucide-react';

import { firstPress } from '@/shared/lib/first-press';

import { controlClass } from '../control-class';
import { ICON_SIZE } from '../tokens/icon-size';

/** One request the person can give with a press, as one line: at rest, and under an answer, which it stays quieter than. */
export function AskRow({ words, more = null, onAsk, ...button }: {
  words: string;
  /** Why it is offered: on hover, and for whoever hears the row. */
  more?: string | null;
  onAsk: () => void;
} & Omit<ComponentProps<'button'>, 'type' | 'children' | 'onClick' | 'title' | 'className'>) {
  return (
    <button
      type="button"
      {...button}
      title={more === null ? undefined : `${words}\n${more}`}
      onClick={firstPress(onAsk)}
      className={controlClass({ shape: 'row', size: 'md', tone: 'default', className: 'h-9 w-full gap-2 px-2 text-left text-body leading-body' })}
    >
      <CornerDownRight size={ICON_SIZE.md} aria-hidden className="shrink-0 text-[color:var(--color-text-tertiary)]" />
      <span className="min-w-0 truncate">{words}</span>
      {more === null ? null : <span className="sr-only">{more}</span>}
    </button>
  );
}
