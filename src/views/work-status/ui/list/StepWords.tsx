import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import type { RunningStep } from '@/shared/lib/work-status/signals/running-board';
import { MOTION } from '@/shared/motion';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';

/** A command stays on its line at least this long before the next replaces it. */
export const RUN_LINE_HOLD_MS = 2000;

export type StepInk = 'primary' | 'secondary' | 'tertiary';

const INK: Record<StepInk, string> = {
  primary: 'text-[color:var(--color-text-primary)]',
  secondary: 'text-[color:var(--color-text-secondary)]',
  tertiary: 'text-[color:var(--color-text-tertiary)]',
};
const PLAIN_CLASS = 'whitespace-nowrap text-[color:var(--color-text-tertiary)]';

/** What a step's line names: its own key, so a held line knows when the step changed. */
const stepKey = (step: RunningStep | null) => (step ? `${step.step.startedAtMs}:${step.step.tool}` : '');

/**
 * `value`, held at least `RUN_LINE_HOLD_MS` once shown: a newer one waits out the rest of the hold.
 * Nothing shown is never held. O(1).
 */
function useHeld<T>(value: T, key: string): T {
  const [shown, setShown] = useState(() => ({ key, value, atMs: Date.now() }));
  // An empty line holds nothing: the first step shows at once.
  if (shown.key === '' && key !== '') setShown({ key, value, atMs: shown.atMs });
  const changed = shown.key !== '' && key !== shown.key;
  useTimeout(() => setShown({ key, value, atMs: Date.now() }), changed ? { at: shown.atMs + RUN_LINE_HOLD_MS } : null);
  return changed ? shown.value : value;
}

/**
 * A step as written: its command or tool and target in mono, cut only between whole arguments (a
 * word that does not fit drops to a hidden second line), then in plain type the agent's own
 * description of a script, or its line count. A failed step says so. `withKind` adds the kind when
 * certain, for the opened agent: on a row it read as one more argument of the command.
 */
export function StepWords({ step, ink, testId = 'running-step', withKind = false }: { step: RunningStep | null; ink: StepInk; testId?: string; withKind?: boolean }) {
  const t = useTranslations('workStatus');
  const shown = useHeld(step, stepKey(step));
  const reduced = usePrefersReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);
  const shownKey = stepKey(shown);
  const firstKey = useRef(shownKey);
  useLayoutEffect(() => {
    if (shownKey === firstKey.current || reduced) return;
    firstKey.current = shownKey;
    ref.current?.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: MOTION.base.duration * 1000, easing: `cubic-bezier(${MOTION.base.ease.join(', ')})` });
  }, [shownKey, reduced]);
  if (!shown) return <span data-testid={testId} />;
  const { line } = shown.step;
  const command = line.full !== null;
  const script = line.scriptLines !== null;
  const words = script ? line.words.slice(0, 1) : line.words;
  return (
    <span ref={ref} data-testid={testId} title={line.full ?? undefined} className="flex h-5 min-w-0 flex-wrap items-baseline gap-x-2 overflow-hidden">
      {!command ? <span className={PLAIN_CLASS}>{shown.step.tool}</span> : null}
      {words.length > 0 ? (
        <code className={cn('flex min-w-0 flex-wrap gap-x-[1ch] font-mono', INK[ink])}>
          {words.map((word, index) => <span key={index} className="whitespace-pre">{word}</span>)}
        </code>
      ) : null}
      {script ? <span className={PLAIN_CLASS}>{line.description ?? t('row.script', { count: line.scriptLines ?? 0 })}</span> : null}
      {withKind && shown.kind ? <span className={PLAIN_CLASS}>{t(`kind.${shown.kind}`)}</span> : null}
      {shown.step.failed && !shown.running ? <span className="whitespace-nowrap text-[color:var(--workshop-act-text)]">{t('row.stepFailed')}</span> : null}
    </span>
  );
}
