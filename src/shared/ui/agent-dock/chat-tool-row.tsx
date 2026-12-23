import type { HTMLAttributes, ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { workingShimmer } from '@/shared/lib/agent-chat/working-ink';

/** One turn's tool rows, set behind one hairline so they read as a single quiet group. */
export function ChatToolRun({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...props}
      className={cn('flex flex-col gap-0.5 border-l border-[color:var(--color-divider)] pl-2', className)}
    />
  );
}

/** The hollow ring that marks the one line still at work; the words beside it say what works. */
export function RunningRing() {
  return <span aria-hidden data-tool-running className="size-1.5 shrink-0 rounded-full border border-[color:var(--color-indigo-accent)]" />;
}

/**
 * One tool call in the product's words: what it did, what it named, and how it ended at the right.
 * `working` sweeps the words while the call runs; `broke` marks a failed or stopped call.
 */
export function ChatToolRow({
  label,
  repeat = null,
  target = null,
  outcome,
  outcomeTestId,
  running,
  working,
  broke,
  className,
  ...props
}: Omit<HTMLAttributes<HTMLParagraphElement>, 'children'> & {
  label: ReactNode;
  repeat?: ReactNode;
  target?: ReactNode;
  outcome: ReactNode;
  outcomeTestId: string;
  running: boolean;
  working: boolean;
  broke: boolean;
}) {
  return (
    <p
      {...props}
      className={cn(
        'flex items-center gap-1.5 text-label leading-label',
        running && !broke ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]',
        // 9px = the run's border-l plus pl-2 in `ChatToolRun`; change them together.
        broke && '-ml-[9px] border-l border-[color:var(--color-danger-a50)] pl-2',
        className,
      )}
    >
      {running ? <RunningRing /> : null}
      <span data-tool-label-text className={cn('min-w-0 max-w-[45%] shrink truncate', workingShimmer(working))}>
        {label}
      </span>
      {repeat}
      {target}
      <span
        data-testid={outcomeTestId}
        className={cn(
          'ml-auto shrink-0 tabular-nums',
          broke && 'font-[var(--font-weight-emphasis)]',
          workingShimmer(working),
        )}
      >
        {outcome}
      </span>
    </p>
  );
}

/** The target slot's class: it takes the row's spare width and truncates first. */
export const CHAT_TOOL_TARGET_CLASS = 'min-w-0 flex-1 truncate';
