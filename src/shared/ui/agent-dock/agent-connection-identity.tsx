import { SquareTerminal } from 'lucide-react';

import { badgeClass } from '../badge-class';
import { ICON_SIZE } from '../tokens/icon-size';

/** Who answers in a talk that stands under no head of its own, and where what it reads goes. */
export function AgentConnectionIdentity({ label, name, badge, note }: {
  /** The block's accessible name. */
  label: string;
  name: string;
  badge: string;
  note: string;
}) {
  return (
    <section
      aria-label={label}
      data-testid="agent-connection-identity"
      className="grid shrink-0 grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1 border-b border-[color:var(--color-divider)] pb-3"
    >
      <span
        aria-hidden
        className="flex size-7 items-center justify-center rounded-full border border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-secondary)]"
      >
        <SquareTerminal size={ICON_SIZE.md} aria-hidden />
      </span>
      <p className="min-w-0 truncate text-body font-[var(--font-weight-emphasis)] leading-body text-[color:var(--color-text-primary)]">{name}</p>
      <span
        className={badgeClass({
          shape: 'micro',
          className: 'shrink-0 whitespace-nowrap bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-secondary)]',
        })}
      >
        {badge}
      </span>
      <p data-testid="agent-connection-note" className="col-start-2 break-keep text-label leading-label tracking-label text-[color:var(--color-text-tertiary)]">{note}</p>
    </section>
  );
}
