import { useId, useState } from 'react';

import { cn } from '@/shared/lib/cn';
import { Button, RowDisclosure } from '@/shared/ui';

/** The exact text a press would send, folded under a button. */
export function RequestText({ request, label, testId, className }: { request: string; label: string; testId: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={cn('min-w-0', className)}>
      <Button variant="outline" size="sm" data-testid={`${testId}-show`} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        {label}
      </Button>
      <RowDisclosure open={open} id={id} className="pt-3">
        <pre
          data-testid={`${testId}-request`}
          tabIndex={0}
          role="region"
          aria-label={label}
          className="max-h-96 overflow-y-auto rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-recessed)] px-3 py-2.5 font-mono text-label whitespace-pre-wrap text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]"
        >
          {request}
        </pre>
      </RowDisclosure>
    </div>
  );
}
