import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

import { cn } from '@/shared/lib/cn';

import { controlClass } from '../control-class';
import { ICON_SIZE } from '../tokens/icon-size';
import { WorkingText } from './working-text';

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
 * `working` sweeps the words while the call runs; `broke` marks a failed call, `stopped` one the
 * person ended, which is no failure and carries no danger colour.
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
  stopped = false,
  className,
  ...props
}: Omit<HTMLAttributes<HTMLParagraphElement>, 'children'> & {
  label: string;
  repeat?: ReactNode;
  target?: ReactNode;
  outcome: ReactNode;
  outcomeTestId: string;
  running: boolean;
  working: boolean;
  broke: boolean;
  stopped?: boolean;
}) {
  const outcomeClass = cn(
    'ml-auto shrink-0 tabular-nums',
    broke && 'font-[var(--font-weight-emphasis)]',
    stopped && 'text-[color:var(--color-text-secondary)]',
  );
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
      <WorkingText data-tool-label-text className="min-w-0 max-w-[45%] shrink truncate" working={working} words={label} />
      {repeat}
      {target}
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
  outcome: ReactNode;
}) {
  return (
    <button
      {...props}
      type="button"
      aria-expanded={open}
      onClick={() => onOpenChange(!open)}
      className={controlClass({
        shape: 'link',
        size: 'md',
        tone: 'default',
        hoverInk: 'strong',
        className: 'flex min-h-0 w-full items-center gap-1.5 text-left text-label leading-label',
      })}
    >
      <ChevronRight aria-hidden size={ICON_SIZE.sm} className={cn('shrink-0 transition-transform duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none', open && 'rotate-90')} />
      <span data-tool-label-text className="min-w-0 max-w-[45%] shrink truncate">{label}</span>
      {target}
      <span className="ml-auto shrink-0">{outcome}</span>
    </button>
  );
}

/** The target slot's class: it takes the row's spare width and truncates first. */
export const CHAT_TOOL_TARGET_CLASS = 'min-w-0 flex-1 truncate';

/** The file a finished row opens: a press the height of the row's own line, underlined so it reads as one. */
export const CHAT_TOOL_FILE_LINK_CLASS = controlClass({
  shape: 'link',
  size: 'md',
  tone: 'default',
  hoverInk: 'strong',
  className: 'block min-h-0 min-w-0 truncate rounded-micro leading-label underline decoration-[color:var(--color-border-strong)] underline-offset-[3px]',
});
