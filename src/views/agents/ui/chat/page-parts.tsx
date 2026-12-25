import { useId, type ReactNode } from 'react';

import { useDelayedVisible } from '@/shared/lib/render-timing/use-presence';
import { cn } from '@/shared/lib/cn';

/**
 * The page of one agent, drawn by lines and distances alone: a name column, and one text edge that every
 * row, press and sentence starts on. What marks a row stands in the gutter before that edge. The
 * narrower values hold below `xl`, the wider ones from there up, and the measure stays the same beyond.
 */
export function AgentSheet({ name, note, above, children, ...data }: { name: string; note?: ReactNode; above?: ReactNode; children: ReactNode; [data: `data-${string}`]: string }) {
  return (
    <article aria-labelledby="agents-chat-detail-name" {...data} className="w-full max-w-[60rem] px-8 pt-7 pb-10 xl:px-12 xl:pt-10">
      {above}
      <h2
        id="agents-chat-detail-name"
        className="break-keep [overflow-wrap:anywhere] text-display leading-display font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]"
      >
        {name}
      </h2>
      {note ? <p data-testid="agents-chat-account" className="mt-2 break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">{note}</p> : null}
      <div className={cn('divide-y divide-[color:var(--color-divider)]', note ? 'mt-7' : 'mt-5')}>{children}</div>
    </article>
  );
}

export function SheetSection({ title, under, children, ...data }: { title: ReactNode; under?: ReactNode; children: ReactNode; [data: `data-${string}`]: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id} {...data} className="grid grid-cols-[9.5rem_minmax(0,1fr)] py-5 first:pt-0 xl:grid-cols-[12.5rem_minmax(0,1fr)]">
      <div className="min-w-0 break-keep py-2 pr-10 text-balance">
        <h3 id={id} className="text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{title}</h3>
        {under ? <p className="mt-1 text-label leading-label text-[color:var(--color-text-tertiary)]">{under}</p> : null}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** One line of a section: words on the text edge, presses at the right edge. */
export function SheetRow({ children, press, attention = false }: { children: ReactNode; press?: ReactNode; attention?: boolean }) {
  return (
    <div className="relative flex min-h-9 min-w-0 items-start justify-between gap-6 py-2">
      {attention ? <AttentionDot /> : null}
      <div className={cn('min-w-0 flex-1 break-keep text-body leading-body', attention ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>{children}</div>
      {press ? <div className="flex shrink-0 items-start gap-6">{press}</div> : null}
    </div>
  );
}

/** Something here waits for the person. Still, so that it does not pull at the eye while they read. */
function AttentionDot() {
  return (
    <span aria-hidden data-attention-dot className="absolute -left-7 top-2 flex h-5 w-4 items-center justify-center">
      <span className="size-2 rounded-full bg-[color:var(--color-status-warning)]" />
    </span>
  );
}

/** A second sentence under a row's own. */
export function RowNote({ children, testId }: { children: ReactNode; testId?: string }) {
  return <p data-testid={testId} className="max-w-[var(--measure-prose)] break-keep pb-2 text-body leading-prose text-[color:var(--color-text-tertiary)]">{children}</p>;
}

/** Presses that stand on the text edge, under what they answer. */
export function PressLine({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex min-w-0 flex-wrap items-start gap-x-6 gap-y-2', className)}>{children}</div>;
}

/** Said while the computer is asked, and only once that takes long enough to notice. */
export function AskingRow({ children }: { children: ReactNode }) {
  const shown = useDelayedVisible(true, 200);
  return <SheetRow><span role="status" className="text-[color:var(--color-text-tertiary)]">{shown ? children : null}</span></SheetRow>;
}
