import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import type { TrailStep } from '@/shared/lib/work-status/tauri-work-status';

import { fitWords } from './fit-words';

/** A command stays on its line at least this long before the next replaces it. */
export const LINE_HOLD_MS = 2000;

export interface StepOnLine {
  tool: string;
  line: TrailStep['line'] & { full?: string | null };
  startedAtMs: number;
  endedAtMs: number | null;
  failed: boolean;
}

export type StepInk = 'primary' | 'secondary';

export interface StepLineProps {
  step: StepOnLine;
  /** In characters. */
  room: number;
  ink: StepInk;
  className?: string;
  /** The face of the command itself. */
  codeClass?: string;
}

const keyOf = (step: StepOnLine) => `${step.startedAtMs}:${step.tool}`;

/** `step`, or the one before it until that was shown for `LINE_HOLD_MS` and the pointer is off the line. */
function useHeldStep(step: StepOnLine, pointed: boolean): StepOnLine {
  const [shown, setShown] = useState(() => ({ step, atMs: Date.now() }));
  const waits = keyOf(step) !== keyOf(shown.step);
  useTimeout(() => setShown({ step, atMs: Date.now() }), waits && !pointed ? { at: shown.atMs + LINE_HOLD_MS } : null);
  return waits ? shown.step : step;
}

/**
 * A step as written, in at most `room` characters: its command in the code face, a file tool's name
 * before its file, or the agent's own words for a script that says nothing by itself. A failed step
 * is red. The whole text is its tooltip.
 */
export function StepLine({ step, room, ink, className, codeClass = 'font-mono' }: StepLineProps) {
  const t = useTranslations('workStatus.row');
  const { line, tool, failed } = step;
  const script = line.scriptLines !== null;
  const command = script ? line.words.slice(0, 1) : line.words;
  const words = tool && tool !== 'Bash' ? [tool, ...command] : command;
  const code = script && line.description ? '' : fitWords(words, room);
  const said = script ? (line.description ?? t('script', { count: line.scriptLines ?? 0 })) : null;
  return (
    <span
      data-testid="monitor-step"
      title={line.full ?? (words.join(' ') || said) ?? undefined}
      className={cn('block truncate', failed ? 'text-[color:var(--workshop-act-text)]' : ink === 'primary' ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]', className)}
    >
      {code ? <code className={cn('[font-variant-ligatures:none]', codeClass)}>{code}</code> : null}
      {code && said ? ' ' : null}
      {said}
      {failed ? <span className="sr-only"> {t('stepFailed')}</span> : null}
    </span>
  );
}

/** A `StepLine` that changes at most every two seconds, and never under the pointer. */
export function LiveStepLine({ step, ...rest }: StepLineProps) {
  const [pointed, setPointed] = useState(false);
  const shown = useHeldStep(step, pointed);
  return (
    <span className="block min-w-0 flex-1" onPointerEnter={() => setPointed(true)} onPointerLeave={() => setPointed(false)}>
      <span key={keyOf(shown)} className="motion-swap-in block">
        <StepLine step={shown} {...rest} />
      </span>
    </span>
  );
}
