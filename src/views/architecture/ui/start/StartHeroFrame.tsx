import type { ReactNode } from 'react';

/** The one large thing of Start here: what it says, its picture, and what to press. */
export function StartHeroFrame({ kind, titleId, title, lead, picture = null, children }: {
  kind: string;
  titleId: string;
  title: ReactNode;
  lead: ReactNode;
  picture?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header data-testid="harness-start-hero" data-hero={kind} className="flex flex-col">
      <h2 id={titleId} className="text-balance text-display font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{title}</h2>
      <div className="mt-1.5 max-w-[44rem] text-pretty text-body-lg text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{lead}</div>
      {picture ? <div className="mt-6">{picture}</div> : null}
      {children ? <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">{children}</div> : null}
    </header>
  );
}

/** The amber knot where something is broken, standing on its line. */
export function BrokenKnot() {
  return (
    <span aria-hidden className="grid size-5.5 shrink-0 place-items-center rounded-full bg-[color:var(--color-status-warning)] text-body font-[var(--font-weight-strong)] text-[color:var(--color-text-on-accent)]">
      !
    </span>
  );
}
