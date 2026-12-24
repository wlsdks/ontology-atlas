import { useEffect, useRef, useState } from 'react';

import { cn } from '@/shared/lib/cn';
import { holdFor, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { Chip } from './controls';

const ARM_MS = 3000;
/** Long enough to read a sentence beside the question. */
const ARM_WITH_NOTE_MS = 8000;
const CONFIRM_GUARD_MS = 400;

/** A press that asks once: the first arms it for a few seconds, the second confirms, and a double-click does not. */
export function useArmedPress(onConfirm: () => void | Promise<void>, hasNote = false): { armed: boolean; press: () => void } {
  const [armed, setArmed] = useState(false);
  const timer = useRef<CancelDelay | null>(null);
  const armedAt = useRef(0);
  useEffect(
    () => () => {
      timer.current?.();
    },
    [],
  );
  const press = () => {
    if (!armed) {
      armedAt.current = Date.now();
      setArmed(true);
      timer.current = holdFor(() => setArmed(false), hasNote ? ARM_WITH_NOTE_MS : ARM_MS);
      return;
    }
    if (Date.now() - armedAt.current < CONFIRM_GUARD_MS) return;
    timer.current?.();
    setArmed(false);
    void onConfirm();
  };
  return { armed, press };
}

export function ArmedChip({
  label,
  armedLabel,
  note = null,
  onConfirm,
  testId,
  ariaLabel,
}: {
  label: string;
  armedLabel: string;
  /** What else the second press does, said under the chip once armed. */
  note?: string | null;
  onConfirm: () => void | Promise<void>;
  testId: string;
  ariaLabel?: string;
}) {
  const { armed, press } = useArmedPress(onConfirm, note !== null);
  const chip = (
    <Chip
      size="lg"
      tone={armed ? 'danger' : 'secondary'}
      hoverInk={armed ? 'none' : 'strong'}
      hoverBorder={armed ? 'none' : 'strong'}
      data-testid={testId}
      aria-label={ariaLabel ? `${ariaLabel} · ${armed ? armedLabel : label}` : undefined}
      onClick={press}
      className={cn(
        'shrink-0 border-[color:var(--color-border-soft)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] focus-visible:ring-inset',
        armed ? 'border-[color:var(--color-danger-a32)] hover:bg-[color:var(--color-danger-a10)]' : null,
      )}
    >
      {armed ? armedLabel : label}
    </Chip>
  );
  if (note === null) return chip;
  return (
    <span className="grid shrink-0 justify-items-end gap-1">
      {chip}
      <span role="status" className="max-w-[16rem] text-right text-label text-[color:var(--color-text-secondary)]">
        {armed ? note : null}
      </span>
    </span>
  );
}
