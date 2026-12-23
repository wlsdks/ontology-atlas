import { useId, type ReactNode, type Ref } from 'react';
import { ChevronRight, Plus, type LucideIcon } from 'lucide-react';

import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/**
 * Automations before the first one exists: one question over the real things it can do, a row each.
 * A row is the choice itself, so there is no main button beside them.
 */
export function AutomationStarts({ title, body, notice, children, testId }: {
  title: string;
  body: string;
  /** A line that stands before the rows, such as a schedule file Atlas could not read. */
  notice?: ReactNode;
  children: ReactNode;
  testId: string;
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} data-testid={testId} className="flex min-w-0 flex-col">
      <h2 id={titleId} className="break-keep text-hero leading-hero font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]">{title}</h2>
      <p className="mt-2 max-w-prose break-keep text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{body}</p>
      {notice}
      <div className="mt-9">{children}</div>
    </section>
  );
}

export function AutomationStartList({ children }: { children: ReactNode }) {
  return <ul className="flex min-w-0 list-none flex-col divide-y divide-[color:var(--color-divider)] border-y border-[color:var(--color-divider)] p-0">{children}</ul>;
}

/** One thing to run: its name, what it does, and at the right what it uses and what it changes. The whole row is the button. */
export function AutomationStartRow({ Icon, name, does, facts, unavailable = false, busy = false, failure, adds, onStart, buttonRef, testId, dataName }: {
  Icon: LucideIcon;
  name: string;
  does: string;
  facts: readonly string[];
  /** It cannot run in this folder; `facts` then says why, and a press does nothing. */
  unavailable?: boolean;
  busy?: boolean;
  /** Why the last press came to nothing. */
  failure?: string | null;
  /** The press itself adds the thing, with no next screen: what it does, for a reader who cannot see the `+`. */
  adds?: string;
  onStart: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
  testId: string;
  dataName?: string;
}) {
  const factsId = useId();
  const Onward = adds ? Plus : ChevronRight;
  return (
    <li className="min-w-0">
      <button
        ref={buttonRef}
        type="button"
        aria-disabled={unavailable || busy || undefined}
        aria-busy={busy || undefined}
        aria-describedby={factsId}
        data-testid={testId}
        data-name={dataName}
        onClick={() => { if (!unavailable && !busy) onStart(); }}
        className={cn(
          'grid w-full grid-cols-[1.25rem_minmax(0,1fr)_11rem_1.25rem] items-start gap-x-5 py-5 text-left transition-[background-color] motion-reduce:transition-none',
          'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
          unavailable ? 'cursor-default' : 'hover:bg-[color:var(--color-overlay-1)]',
        )}
      >
        <Icon size={ICON_SIZE.lg} aria-hidden className={cn('mt-0.5 size-5', unavailable ? 'text-[color:var(--color-text-quaternary)]' : 'text-[color:var(--color-text-secondary)]')} />
        <span className="min-w-0">
          <span className={cn('block break-keep text-title leading-title font-[var(--font-weight-strong)] [overflow-wrap:anywhere]', unavailable ? 'text-[color:var(--color-text-quaternary)]' : 'text-[color:var(--color-text-primary)]')}>{name}</span>
          <span className="mt-1 block break-keep text-body leading-body text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{does}</span>
        </span>
        <span id={factsId} className="mt-0.5 min-w-0 break-keep text-body leading-body text-[color:var(--color-text-tertiary)]">
          {adds && facts.length === 0 ? <span className="sr-only">{adds}</span> : null}
          {facts.map((fact) => <span key={fact} className="block">{fact}</span>)}
        </span>
        {unavailable ? null : <Onward size={ICON_SIZE.lg} aria-hidden className="mt-1 justify-self-end text-[color:var(--color-text-tertiary)]" />}
      </button>
      {failure ? <p role="alert" data-testid={`${testId}-failed`} className="pb-4 pl-10 text-label leading-label text-[color:var(--color-status-warning)]">{failure}</p> : null}
    </li>
  );
}
