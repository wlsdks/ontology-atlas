import type { ComponentProps, PointerEvent, ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { firstPress } from '@/shared/lib/first-press';

import { CONTROL_DISABLED_CLASS, CONTROL_PRESS_TRAVEL } from '../control-class';

/** The hit box: it never moves on hover, and travels one pixel while pressed, like `Button`. */
// Tailwind reads these class names from the source text, so each variant is written out in full.
const CHAT_CHOICE_CLASS = cn(
  CONTROL_DISABLED_CLASS,
  CONTROL_PRESS_TRAVEL,
  'group/choice relative block w-full rounded-card text-left transition-[translate] focus-visible:outline-hidden',
);

const CARD_CLASS = cn(
  'relative isolate flex h-full min-h-10 items-center gap-3 overflow-hidden rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] px-3.5 py-2 shadow-[inset_0_1px_0_var(--color-overlay-3)] transition-[translate,border-color,box-shadow]',
  'group-[:enabled:hover]/choice:-translate-y-px group-[:enabled:hover]/choice:border-[color:var(--color-indigo-accent-a50)] group-[:enabled:hover]/choice:ring-1 group-[:enabled:hover]/choice:ring-[color:var(--color-indigo-accent-a32)]',
  'group-[:focus-visible]/choice:-translate-y-px group-[:focus-visible]/choice:border-[color:var(--color-indigo-accent-a50)] group-[:focus-visible]/choice:ring-2 group-[:focus-visible]/choice:ring-[color:var(--color-indigo-focus-ring)]',
  'group-active/choice:translate-y-0',
);

const LIFT_LAYER_CLASS = cn(
  'pointer-events-none absolute inset-0 -z-10 bg-[color:var(--color-overlay-2)] opacity-0 transition-[opacity,background-color]',
  'group-[:enabled:hover]/choice:opacity-100 group-[:focus-visible]/choice:opacity-100 group-[:enabled:active]/choice:bg-[color:var(--color-indigo-accent-a12)]',
);

const SPOTLIGHT_CLASS = cn(
  'pointer-events-none absolute inset-0 -z-10 opacity-0 transition-opacity',
  'bg-[radial-gradient(circle_at_var(--spot-x,50%)_var(--spot-y,50%),var(--color-indigo-accent-a12),transparent_60%)]',
  'group-[:enabled:hover]/choice:opacity-100 group-[:focus-visible]/choice:opacity-100',
);

/** `accent` marks the one choice the person most likely wants; the rest stay neutral. */
const GLYPH_CLASS = {
  accent:
    'border-[color:var(--color-indigo-accent-a32)] bg-[color:var(--color-indigo-accent-a12)] text-[color:var(--color-indigo-accent)]',
  neutral:
    'border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-secondary)]',
} as const;

/** Moves the hover light to the pointer. */
function followChoicePointer(event: PointerEvent<HTMLButtonElement>) {
  const box = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty('--spot-x', `${event.clientX - box.left}px`);
  event.currentTarget.style.setProperty('--spot-y', `${event.clientY - box.top}px`);
}

/**
 * A choice in a chat: an optional glyph tile, the choice in words, and one line on why or what it does. Many send
 * at once, so no choice answers the second press of a double click on what stood there before.
 */
export function ChatChoice({ glyph, label, detail, badge, tone, wraps, onChoose, className, ...button }: ChoiceFace & {
  onChoose: () => void;
} & Omit<ComponentProps<'button'>, keyof ChoiceFace | 'type' | 'children' | 'onClick' | 'onPointerMove'>) {
  return (
    <button type="button" {...button} className={cn(CHAT_CHOICE_CLASS, className)} onPointerMove={followChoicePointer} onClick={firstPress(onChoose)}>
      <ChatChoiceFace glyph={glyph} label={label} detail={detail} badge={badge} tone={tone} wraps={wraps} />
    </button>
  );
}

interface ChoiceFace {
  glyph?: ReactNode;
  label: ReactNode;
  detail?: ReactNode;
  badge?: ReactNode;
  tone?: keyof typeof GLYPH_CLASS;
  /** Whole sentences wrap: the label to two lines, the detail in full; short labels truncate. */
  wraps?: boolean;
}

function ChatChoiceFace({
  glyph = null,
  label,
  detail = null,
  badge = null,
  tone = 'accent',
  wraps = false,
}: ChoiceFace) {
  return (
    <span className={CARD_CLASS}>
      <span aria-hidden className={LIFT_LAYER_CLASS} />
      <span aria-hidden className={SPOTLIGHT_CLASS} />
      {glyph ? (
        <span
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-chip border',
            GLYPH_CLASS[tone],
          )}
        >
          {glyph}
        </span>
      ) : null}
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              'min-w-0 text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]',
              wraps ? 'line-clamp-2 break-keep' : 'truncate',
            )}
          >
            {label}
          </span>
          {badge}
        </span>
        {detail ? (
          <span
            className={cn(
              'text-label leading-label text-[color:var(--color-text-tertiary)]',
              wraps ? 'break-keep' : 'truncate',
            )}
          >
            {detail}
          </span>
        ) : null}
      </span>
    </span>
  );
}
