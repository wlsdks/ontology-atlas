import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

import { cn } from '@/shared/lib/cn';

import { controlClass } from '../control-class';
import { ICON_SIZE } from '../tokens/icon-size';
import { WorkingText } from './working-text';

/** Every step is one row of this height, set apart by a line; the body's edge hides the first one's. */
export const CHAT_STEP_ROW_CLASS = 'flex min-h-9 w-full items-center gap-2 border-t border-[color:var(--color-border-soft)] px-3 text-left text-body leading-body';

/** The act stands in one column, so that what it was done to begins in one line. */
export const CHAT_STEP_ACT_CLASS = 'min-w-10 max-w-[45%] shrink-0 truncate text-[color:var(--color-text-tertiary)]';

/** The steps of a turn in the order they ran, as one body on the code ground. `isJoined`: under the request that set them off. */
export function ChatToolRun({ className, isJoined = false, children, ...props }: HTMLAttributes<HTMLDivElement> & { isJoined?: boolean }) {
  return (
    <div
      {...props}
      className={cn('overflow-hidden border border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)]', isJoined ? '-mt-3 rounded-b-card border-t-0' : 'rounded-card', className)}
    >
      <div className="-mt-px flex flex-col">{children}</div>
    </div>
  );
}

/** The hollow ring that marks the one line still at work; the words beside it say what works. */
export function RunningRing() {
  return <span aria-hidden data-tool-running className="size-1.5 shrink-0 rounded-full border border-[color:var(--color-indigo-accent)]" />;
}

/**
 * One tool call in the product's words: what it did, what it named, and how it ended at the right.
 * `working` sweeps the words while the call runs; `broke` marks a failed call, `stopped` one the
 * person ended, which is no failure and carries no danger colour.
 */
export function ChatToolRow({
  label,
  repeat = null,
  target = null,
  figures = null,
  outcome,
  outcomeTestId,
  running,
  working,
  broke,
  stopped = false,
  isQuiet = false,
  className,
  ...props
}: Omit<HTMLAttributes<HTMLParagraphElement>, 'children'> & {
  label: string;
  repeat?: ReactNode;
  target?: ReactNode;
  /** The lines it changed. */
  figures?: ReactNode;
  outcome: ReactNode;
  outcomeTestId: string;
  running: boolean;
  working: boolean;
  broke: boolean;
  stopped?: boolean;
  /** It ended as it should, which its line says by itself. */
  isQuiet?: boolean;
}) {
  const outcomeClass = isQuiet ? 'sr-only' : cn(
    'shrink-0 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]',
    !running && 'ml-auto',
    broke && 'font-[var(--font-weight-emphasis)] text-[color:var(--color-danger-text)]',
    stopped && 'text-[color:var(--color-text-secondary)]',
  );
  return (
    <p
      {...props}
      className={cn(CHAT_STEP_ROW_CLASS, className)}
    >
      <WorkingText data-tool-label-text className={CHAT_STEP_ACT_CLASS} working={working} words={label} />
      {target}
      {repeat}
      {figures}
      {running ? <span className="ml-auto flex shrink-0"><RunningRing /></span> : null}
      {typeof outcome === 'string' ? (
        <WorkingText data-testid={outcomeTestId} className={outcomeClass} working={working} words={outcome} />
      ) : (
        <span data-testid={outcomeTestId} className={outcomeClass}>{outcome}</span>
      )}
    </p>
  );
}

/** Several finished rows as one line. The whole line is the press: it opens the rows under it. */
export function ChatToolFold({ open, onOpenChange, label, target, outcome, ...props }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'onClick' | 'type'> & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: ReactNode;
  target: ReactNode;
  /** For whoever hears it: only rows that ended as they should fold. */
  outcome: ReactNode;
}) {
  return (
    <button
      {...props}
      type="button"
      aria-expanded={open}
      onClick={() => onOpenChange(!open)}
      className={cn(CHAT_STEP_ROW_CLASS, CHAT_STEP_PRESS_CLASS)}
    >
      <span data-tool-label-text className={CHAT_STEP_ACT_CLASS}>{label}</span>
      {target}
      <span className="sr-only">{outcome}</span>
      <StepSign isOpen={open} />
    </button>
  );
}

/** A step that opens: the whole row is the press. */
export const CHAT_STEP_PRESS_CLASS = 'cursor-pointer transition-colors duration-[var(--motion-fast)] hover:bg-[color:var(--color-overlay-1)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

/** At the right end of a row that opens. */
export function StepSign({ isOpen }: { isOpen: boolean }) {
  return <ChevronRight aria-hidden size={ICON_SIZE.sm} className={cn('shrink-0 text-[color:var(--color-text-tertiary)] transition-transform duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none', isOpen && 'rotate-90')} />;
}

/** The target slot's class: it takes the row's spare width and truncates first. */
export const CHAT_TOOL_TARGET_CLASS = 'min-w-0 flex-1 truncate text-[color:var(--color-text-secondary)]';
/** A file or a command, letter for letter. */
export const CHAT_STEP_CODE_CLASS = 'min-w-0 flex-1 truncate font-mono text-code leading-code text-[color:var(--color-text-primary)] [font-variant-ligatures:none]';

/** The file a finished row opens: a press the height of the row's own line, underlined so it reads as one. */
export const CHAT_TOOL_FILE_LINK_CLASS = controlClass({
  shape: 'link',
  size: 'md',
  tone: 'default',
  hoverInk: 'strong',
  className: 'block min-h-0 min-w-0 truncate rounded-micro leading-label underline decoration-[color:var(--color-border-strong)] underline-offset-[3px]',
});
