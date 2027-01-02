import { Check, Terminal } from 'lucide-react';

import { cn } from '@/shared/lib/cn';
import type { CheckOutcome } from '@/widgets/work-monitor';

const ICON = { strokeWidth: 1.8, 'aria-hidden': true } as const;

/** How a command ended, as a sign beside its word. */
export function OutcomeMark({ outcome, className }: { outcome: CheckOutcome; className: string }) {
  if (outcome === 'passed') return <Check {...ICON} className={cn('flex-none', className)} />;
  if (outcome === 'failed') return <span aria-hidden className={cn('grid flex-none place-items-center', className)}><i className="size-2 rotate-45 bg-[color:var(--color-danger-text)]" /></span>;
  return <Terminal {...ICON} className={cn('flex-none', className)} />;
}
