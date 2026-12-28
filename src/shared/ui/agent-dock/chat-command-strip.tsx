import { useState, type HTMLAttributes, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import { controlClass } from '../control-class';
import { RunningRing } from './chat-tool-row';

/**
 * A command the agent ran, as it was written: on the code ground, so it is told apart from what was said about it.
 * One line; a press shows all of it. How it ended is said only where it did not simply end.
 */
export function ChatCommandStrip({ label, command, whole, took, repeat = null, outcome, outcomeTestId, isRunning, isBroken, isQuiet, ...props }: Omit<HTMLAttributes<HTMLDivElement>, 'children'> & {
  /** What the line is, for whoever hears it. */
  label: string;
  command: string;
  /** The command with its own lines, which a press shows. */
  whole: string;
  /** How long it ran, once it is over and that was long enough to say. */
  took: string | null;
  repeat?: ReactNode;
  outcome: ReactNode;
  outcomeTestId: string;
  isRunning: boolean;
  isBroken: boolean;
  /** It ended as it should, which its line says by itself. */
  isQuiet: boolean;
}) {
  const [isWhole, setIsWhole] = useState(false);
  return (
    <div {...props} className="rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)]">
      <button
        type="button"
        aria-expanded={isWhole}
        onClick={() => setIsWhole((whole) => !whole)}
        className={controlClass({ shape: 'row', size: 'sm', tone: 'secondary', className: cn('min-h-8 w-full gap-2 px-2.5 py-1.5 text-left', isWhole && 'items-start') })}
      >
        {isRunning ? <span className={cn('flex shrink-0 items-center', isWhole && 'h-[var(--leading-code)]')}><RunningRing /></span> : null}
        <span data-tool-label-text className="sr-only">{label}</span>
        <span data-testid="talk-tool-target" data-tool-target="query" className={cn('min-w-0 flex-1 font-mono text-code leading-code', isWhole ? 'whitespace-pre-wrap break-all' : 'truncate')}>{isWhole ? whole : command}</span>
        {repeat}
        {took === null ? null : <span className="shrink-0 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{took}</span>}
        <span
          data-testid={outcomeTestId}
          className={isQuiet ? 'sr-only' : cn('shrink-0 text-label leading-label tabular-nums', isBroken ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-danger-text)]' : 'text-[color:var(--color-text-tertiary)]')}
        >
          {outcome}
        </span>
      </button>
    </div>
  );
}
