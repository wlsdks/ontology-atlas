import type { ReactNode } from "react";

/** The one request of the page, first in the text's column: what to bring, the press and what the press does. */
export function SourceAsk({ title, says, press, note, aside }: {
  title: string;
  says: ReactNode;
  press: ReactNode;
  /** What the press does, or how the copy it began goes. */
  note: ReactNode;
  /** Another way in, at the card's right. */
  aside: ReactNode;
}) {
  return (
    <section data-testid="library-start-ask" className="-mx-4 mb-8 rounded-panel bg-[color:var(--color-elevated)] p-4">
      <h3 aria-live="polite" className="text-balance text-display leading-display font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{title}</h3>
      <div className="mt-1 break-keep text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{says}</div>
      <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-3">
        {press}
        <div className="min-w-48 flex-1 break-keep text-label leading-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{note}</div>
        {aside}
      </div>
    </section>
  );
}
