import { useState } from 'react';

import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';

import type { Monitor } from '../../model/monitor-view';
import { withoutNames } from '../../model/use-worktree-load';
import { heldSamples, NO_SAMPLES, STALE_AFTER_MS } from './held-samples';

/**
 * The last samples that carried figures. Hiding the page ends every offer Rust made, so
 * `offersStand` is false from then until the next sample, and for one too old to speak of now. What is held here past a failed sample loses its
 * ports and names with the rest.
 */
export function useLastSamples({ load: { sample, namesGone }, visible, nowMs }: Pick<Monitor, 'load' | 'visible' | 'nowMs'>) {
  const [samples, setSamples] = useState(NO_SAMPLES);
  let held = sample === null ? samples : heldSamples(samples, sample, nowMs);
  if (namesGone && held.latest?.sample.ports) held = { ...held, latest: { ...held.latest, sample: withoutNames(held.latest.sample) } };
  if (held !== samples) setSamples(held);
  const latest = held.latest?.sample ?? null;
  const [hiddenAfter, setHiddenAfter] = useState<LoadRead | null>(null);
  if (!visible && hiddenAfter !== latest) setHiddenAfter(latest);
  const isStale = held.latest !== null && nowMs - held.latest.atMs > STALE_AFTER_MS;
  return { latest, readAtMs: held.latest?.atMs ?? 0, withCores: held.withCores?.sample ?? null, isStale, offersStand: visible && !isStale && hiddenAfter !== latest };
}
