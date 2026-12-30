import { Bot, FileText, FlaskConical, Globe, Hammer, Pencil, SquareTerminal, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { useAge } from '@/widgets/work-monitor';
import type { StepDoes } from '../../../model/board/step-does';

export const NAME_CLASS = 'min-w-0 flex-1 truncate text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
const TIME_CLASS = 'flex-none text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]';

export function Time({ sinceMs, nowMs, className, children }: { sinceMs: number; nowMs: number; className?: string; children: (age: string) => ReactNode }) {
  return <span className={cn(TIME_CLASS, className)}>{children(useAge(sinceMs, nowMs).words)}</span>;
}

const MARKS: Record<StepDoes, LucideIcon> = { reads: FileText, edits: Pencil, tests: FlaskConical, builds: Hammer, web: Globe, runs: SquareTerminal };

/** What a step is at, as a picture; the kind of program where no step was read. */
export function DoesMark({ does }: { does: StepDoes | null }) {
  const Mark = does === null ? Bot : MARKS[does];
  return <span aria-hidden data-does={does ?? undefined} className="relative grid size-8 flex-none place-items-center rounded-chip bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-primary)]"><Mark size={ICON_SIZE.md} /></span>;
}
