import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { MOTION } from '@/shared/motion/tokens';
import { afterDelay } from '@/shared/lib/scheduling/sleep';
import { nextFrame } from '@/shared/lib/scheduling/frame-loop';

/** A leaving row stays as long as its close runs: `--motion-base`, which the row's classes name. */
const LEAVE_MS = MOTION.base.duration * 1000;

/** `enter`: drawn closed for one frame, then opened; `leave`: closing, then gone. */
export type RowPhase = 'enter' | 'shown' | 'leave';

export interface PresentRow<T> {
  key: string;
  row: T;
  phase: RowPhase;
}

/**
 * The rows to draw, with the ones that just left kept where they stood until their close ends,
 * so a row that arrives or goes while the page is open opens or closes once instead of cutting.
 * The first rows a list draws are simply there: arriving at the page is not an arrival of rows.
 */
export function useRowPresence<T>(rows: readonly T[], keyOf: (row: T) => string): PresentRow<T>[] {
  const [leaving, setLeaving] = useState<ReadonlyMap<string, { row: T; after: string | null }>>(new Map());
  const [entering, setEntering] = useState<ReadonlySet<string>>(new Set());
  const previous = useRef<{ keys: string[]; rows: Map<string, T> } | null>(null);

  const keys = rows.map(keyOf);
  const signature = keys.join('\0');

  useLayoutEffect(() => {
    const before = previous.current;
    const byKey = new Map(rows.map((row) => [keyOf(row), row] as const));
    previous.current = { keys: rows.map(keyOf), rows: byKey };
    if (!before) return;
    const now = new Set(byKey.keys());
    const gone = before.keys.filter((key) => !now.has(key));
    const added = [...now].filter((key) => !before.rows.has(key));
    if (gone.length) {
      setLeaving((held) => {
        const next = new Map(held);
        for (const key of gone) {
          const index = before.keys.indexOf(key);
          next.set(key, { row: before.rows.get(key)!, after: index > 0 ? before.keys[index - 1]! : null });
        }
        return next;
      });
    }
    if (added.length) setEntering((held) => new Set([...held, ...added]));
    // `rows` and `keyOf` are read through `signature`: the same keys are the same list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  useEffect(() => {
    if (entering.size === 0) return undefined;
    return nextFrame(() => setEntering(new Set()));
  }, [entering]);

  useEffect(() => {
    if (leaving.size === 0) return undefined;
    const timer = afterDelay(() => setLeaving(new Map()), LEAVE_MS);
    return () => timer?.();
  }, [leaving]);

  const present: PresentRow<T>[] = rows.map((row, index) => ({ key: keys[index]!, row, phase: entering.has(keys[index]!) ? 'enter' : 'shown' }));
  for (const [key, { row, after }] of leaving) {
    if (keys.includes(key)) continue;
    const at = after === null ? 0 : present.findIndex((item) => item.key === after) + 1;
    present.splice(at <= 0 && after !== null ? present.length : at, 0, { key, row, phase: 'leave' });
  }
  return present;
}
