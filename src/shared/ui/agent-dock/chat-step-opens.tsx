import { useId, type HTMLAttributes, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import { CHAT_STEP_ACT_CLASS, CHAT_STEP_CODE_CLASS, CHAT_STEP_PRESS_CLASS, CHAT_STEP_ROW_CLASS, RunningRing, StepSign } from './chat-tool-row';

/**
 * A step that opens under its own row: a command as it was written, or a changed file. How it ended is said
 * only where it did not simply end.
 */
export function ChatStepOpens({ label, target, title, figures = null, repeat = null, outcome, outcomeTestId, isRunning, isBroken, isQuiet, isOpen, onOpenChange, targetKind, children, ...props }: Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
  label: string;
  target: string;
  /** The target whole, on hover. */
  title: string;
  /** How long it ran, or the lines it changed. */
  figures?: ReactNode;
  repeat?: ReactNode;
  outcome: ReactNode;
  outcomeTestId: string;
  isRunning: boolean;
  isBroken: boolean;
  /** It ended as it should, which its line says by itself. */
  isQuiet: boolean;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  targetKind: 'query' | 'path';
}) {
  const id = useId();
  return (
    <div {...props}>
      <button type="button" aria-expanded={isOpen} aria-controls={id} onClick={() => onOpenChange(!isOpen)} className={cn(CHAT_STEP_ROW_CLASS, CHAT_STEP_PRESS_CLASS)}>
        <span data-tool-label-text className={CHAT_STEP_ACT_CLASS}>{label}</span>
        <span data-testid="talk-tool-target" data-tool-target={targetKind} title={title} className={CHAT_STEP_CODE_CLASS}>{target}</span>
        {repeat}
        {isRunning ? <RunningRing /> : null}
        <span
          data-testid={outcomeTestId}
          className={isQuiet ? 'sr-only' : cn('shrink-0 text-label leading-label tabular-nums', isBroken ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-danger-text)]' : 'text-[color:var(--color-text-tertiary)]')}
        >
          {outcome}
        </span>
        {figures}
        <StepSign isOpen={isOpen} />
      </button>
      <div id={id} className="atlas-scroll-quiet max-h-80 overflow-y-auto empty:hidden">
        {isOpen ? children : null}
      </div>
    </div>
  );
}
