import type { ReactNode } from 'react';

import { TerminalPane, type OpenTerminal } from '@/features/terminal';
import { cn } from '@/shared/lib/cn';

/** A terminal that holds nothing Atlas knows more of, as the panel of its tab, or by itself where it has none. `children` stand over it. */
export function PlainTerminal({ id, terminal, name, idPrefix, onLeave, className, children }: { id: string; terminal: OpenTerminal; name: string; idPrefix: string | null; onLeave: () => void; className?: string; children?: ReactNode }) {
  return (
    <div {...(idPrefix === null ? null : { role: 'tabpanel', id: `${idPrefix}-tabpanel-${id}`, 'aria-labelledby': `${idPrefix}-tab-${id}` })} data-testid="work-terminal" data-terminal={id} className={cn('relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden', className)}>
      <div className="isolate flex min-h-0 flex-1 flex-col">
        <TerminalPane terminal={terminal} name={name} onLeave={onLeave} />
      </div>
      {children}
    </div>
  );
}
