import type { ReactNode } from 'react';

/** A section's heading line: its name, a count where a count helps, and one quiet aside at the right. */
export function SectionHeading({ id, title, count, aside }: { id: string; title: string; count?: number; aside?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-4 pb-2">
      <h2 id={id} className="flex min-w-0 items-baseline gap-2 text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
        {title}
        {count !== undefined ? <span className="font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{count}</span> : null}
      </h2>
      {aside ? <div className="flex-none text-label leading-label text-[color:var(--color-text-tertiary)]">{aside}</div> : null}
    </div>
  );
}
