import { useEffect, useRef, useState } from 'react';

import { cn } from '@/shared/lib/cn';
import { holdFor } from '@/shared/lib/scheduling/delays';
import { Chip } from './controls';

const ARM_MS = 3000;
/** Long enough to read a sentence beside the question. */
const ARM_WITH_NOTE_MS = 8000;
const CONFIRM_GUARD_MS = 400;

/** What else the second press does, for the question to say; null for nothing. It must not reject. */
type AskNote = () => Promise<string | null>;

export interface ArmedPress {
  armed: boolean;
  /** The answer to `askNote` is still on its way, and a press does nothing until it is here. */
  asking: boolean;
  note: string | null;
  press: () => void;
}

/** A press that asks once: the first arms it for a few seconds, the second confirms, and a double-click does not. With `askNote`, it confirms only once the note could be read. */
export function useArmedPress(onConfirm: () => void | Promise<void>, askNote?: AskNote): ArmedPress {
  const [question, setQuestion] = useState<{ note: string | null; asking: boolean } | null>(null);
  const askedAt = useRef(0);
  const latest = useRef(0);
  useEffect(() => {
    if (question === null || question.asking) return;
    askedAt.current = Date.now();
    return holdFor(() => setQuestion(null), question.note === null ? ARM_MS : ARM_WITH_NOTE_MS);
  }, [question]);
  useEffect(
    () => () => {
      latest.current += 1;
    },
    [],
  );
  const press = () => {
    if (question === null) {
      const ask = (latest.current += 1);
      setQuestion({ note: null, asking: askNote !== undefined });
      void askNote?.().then((note) => {
        if (latest.current === ask) setQuestion({ note, asking: false });
      });
      return;
    }
    if (question.asking || Date.now() - askedAt.current < CONFIRM_GUARD_MS) return;
    setQuestion(null);
    void onConfirm();
  };
  return { armed: question !== null, asking: question?.asking ?? false, note: question?.note ?? null, press };
}

export function ArmedChip({
  label,
  armedLabel,
  ask,
  onConfirm,
  testId,
  ariaLabel,
}: {
  label: string;
  armedLabel: string;
  /** Finds what else the second press does, said under the chip; `label` stands in it until then. */
  ask?: { label: string; note: AskNote };
  onConfirm: () => void | Promise<void>;
  testId: string;
  ariaLabel?: string;
}) {
  const { armed, asking, note, press } = useArmedPress(onConfirm, ask?.note);
  const shown = asking && ask ? ask.label : armed ? armedLabel : label;
  const chip = (
    <Chip
      size="lg"
      tone={armed ? 'danger' : 'secondary'}
      hoverInk={armed ? 'none' : 'strong'}
      hoverBorder={armed ? 'none' : 'strong'}
      data-testid={testId}
      aria-label={ariaLabel ? `${ariaLabel} · ${shown}` : undefined}
      onClick={press}
      className={cn(
        'shrink-0 border-[color:var(--color-border-soft)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] focus-visible:ring-inset',
        armed ? 'border-[color:var(--color-danger-a32)] hover:bg-[color:var(--color-danger-a10)]' : null,
      )}
    >
      {shown}
    </Chip>
  );
  if (!ask) return chip;
  return (
    <span className="grid shrink-0 justify-items-end gap-1">
      {chip}
      <span role="status" className="max-w-[16rem] text-right text-label text-[color:var(--color-text-secondary)]">
        {note}
      </span>
    </span>
  );
}
