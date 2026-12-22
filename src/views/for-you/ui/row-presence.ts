import { useEffect, useState } from 'react';

import { MOTION } from '@/shared/motion/tokens';
import { holdFor } from '@/shared/lib/scheduling/delays';

/** A leaving row stays as long as its close runs: `--motion-base`, which the row's classes name. */
const LEAVE_MS = MOTION.base.duration * 1000;

/** `enter`: opening from its starting style as it arrives; `leave`: closing, then gone. */
export type RowPhase = 'enter' | 'shown' | 'leave';

export interface PresentRow<T> {
  key: string;
  row: T;
  phase: RowPhase;
}

interface HeldRows<T> {
  /** The keys as last drawn, joined: the same keys are the same list. */
  signature: string;
  keys: readonly string[];
  rows: ReadonlyMap<string, T>;
  /** Rows that just left, each with the key it stood after. */
  leaving: ReadonlyMap<string, { row: T; after: string | null }>;
  entering: ReadonlySet<string>;
}

/** What is drawn once `held`'s list became `rows`: who left it, still closing, and who arrived. */
function nextHeld<T>(held: HeldRows<T>, rows: readonly T[], keys: readonly string[], signature: string): HeldRows<T> {
  const byKey = new Map(rows.map((row, index) => [keys[index]!, row] as const));
  const leaving = new Map([...held.leaving].filter(([key]) => !byKey.has(key)));
  held.keys.forEach((key, index) => {
    if (!byKey.has(key)) leaving.set(key, { row: held.rows.get(key)!, after: index > 0 ? held.keys[index - 1]! : null });
  });
  const entering = new Set(held.keys.length === 0 ? [] : keys.filter((key) => !held.rows.has(key)));
  return { signature, keys, rows: byKey, leaving, entering };
}

/**
 * The rows to draw, with the ones that just left kept where they stood until their close ends,
 * so a row that arrives or goes while the page is open opens or closes once instead of cutting.
 * The first rows a list draws, on arriving at the page or in a list that was empty, are simply there.
 */
export function useRowPresence<T>(rows: readonly T[], keyOf: (row: T) => string): PresentRow<T>[] {
  const keys = rows.map(keyOf);
  const signature = keys.join('\0');
  const [held, setHeld] = useState<HeldRows<T>>(() => ({
    signature,
    keys,
    rows: new Map(rows.map((row, index) => [keys[index]!, row] as const)),
    leaving: new Map(),
    entering: new Set(),
  }));
  // Settled while rendering, so a row that left is never unmounted before it closes: an element
  // put back already closed has nothing to close from.
  if (held.signature !== signature) setHeld(nextHeld(held, rows, keys, signature));

  const { leaving, entering } = held;
  useEffect(() => {
    if (leaving.size === 0) return undefined;
    return holdFor(() => setHeld((now) => (now.leaving === leaving ? { ...now, leaving: new Map() } : now)), LEAVE_MS);
  }, [leaving]);

  const present: PresentRow<T>[] = rows.map((row, index) => ({ key: keys[index]!, row, phase: entering.has(keys[index]!) ? 'enter' : 'shown' }));
  for (const [key, { row, after }] of leaving) {
    if (keys.includes(key)) continue;
    const at = after === null ? 0 : present.findIndex((item) => item.key === after) + 1;
    present.splice(at <= 0 && after !== null ? present.length : at, 0, { key, row, phase: 'leave' });
  }
  return present;
}
