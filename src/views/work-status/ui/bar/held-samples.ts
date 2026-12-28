import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';

import { withoutNames } from '../../model/use-worktree-load';

/** Samples come every five seconds: one older than this is from before the page was hidden, or later ones were late. */
export const STALE_AFTER_MS = 15_000;

/** The last sample that carried each figure, with when it came, so a figure outlives a hidden page. */
export interface HeldSamples {
  latest: { sample: LoadRead; atMs: number } | null;
  /** The first sample after the page was hidden carries no cores. Held for its cores alone, so without ports or outside names. */
  withCores: { sample: LoadRead; atMs: number } | null;
}

export const NO_SAMPLES: HeldSamples = { latest: null, withCores: null };

/** What is held after `sample`, first seen at `nowMs`; itself when nothing changed. */
export function heldSamples(held: HeldSamples, sample: LoadRead | null, nowMs: number): HeldSamples {
  if (sample === null) return held.latest === null ? held : NO_SAMPLES;
  if (held.latest?.sample === sample) return held;
  // Its ports taken away, a sample is still the reading it was.
  const known = sample.mac !== null && held.latest?.sample.mac === sample.mac;
  const latest = { sample, atMs: known ? held.latest!.atMs : nowMs };
  return { latest, withCores: (sample.mac?.cpuCores ?? null) === null ? held.withCores : { ...latest, sample: withoutNames(sample) } };
}
