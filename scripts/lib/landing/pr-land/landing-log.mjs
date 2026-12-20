/**
 * Where a landing's minutes went: one JSON line per `pnpm pr:land <n>`, appended to
 * `atlas/landings.jsonl` in the repository's common Git folder. It is never tracked and never
 * sent anywhere; it exists so the time a landing waits, and on what, can be measured.
 */

import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/** What a landing waits on when nothing more specific was named. */
const OTHER = 'other';

const minutes = (ms) => Math.round(ms / 600) / 100;

/**
 * `deps` whose every `sleep` counts toward the cause last named with `waitingFor(cause)`, and
 * `finish(outcome)`, which writes the line through `deps.recordLanding` and returns it.
 */
export function withLandingLog(deps, number) {
  const startedMs = deps.now();
  const waits = new Map();
  let cause = OTHER;
  const logged = {
    ...deps,
    waitingFor: (next) => {
      cause = next;
    },
    sleep: (seconds) => {
      waits.set(cause, (waits.get(cause) ?? 0) + seconds * 1000);
      deps.sleep(seconds);
    },
  };
  const finish = (outcome) => {
    const endedMs = deps.now();
    const line = {
      pr: number,
      started: new Date(startedMs).toISOString(),
      ended: new Date(endedMs).toISOString(),
      minutes: minutes(endedMs - startedMs),
      waited: Object.fromEntries([...waits].map(([why, ms]) => [why, minutes(ms)])),
      outcome,
    };
    try {
      deps.recordLanding?.(line);
    } catch (error) {
      deps.error(`warning: the landing log could not be written (${error.message})`);
    }
    return line;
  };
  return { deps: logged, finish };
}

/** Appends `line` to the log at `path`, making its folder when needed. */
export function appendLanding(path, line) {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify(line)}\n`);
}
