import { cn } from '@/shared/lib/cn';

/** `quiet`: no threshold passed, the caller's ink. `watch`: amber. `act`: the act text ink. */
export type AgeTone = 'quiet' | 'watch' | 'act';

const TONE_CLASS: Readonly<Record<AgeTone, string>> = {
  quiet: '',
  watch: 'text-[color:var(--color-status-warning)]',
  act: 'text-[color:var(--workshop-act-text)]',
};

/**
 * The age form: a duration in tabular figures. `label` is the age in words the caller formatted
 * from the same `minutes`, which also give the machine-readable duration.
 */
export function AgeFigure({ minutes, label, tone = 'quiet', className }: { minutes: number; label: string; tone?: AgeTone; className?: string }) {
  return (
    <time dateTime={`PT${Math.max(0, Math.floor(minutes))}M`} data-age-tone={tone} className={cn('tabular-nums', TONE_CLASS[tone], className)}>
      {label}
    </time>
  );
}
