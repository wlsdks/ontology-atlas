import type { CommandLoad } from '@/shared/lib/work-status/tauri-work-status';

/** A command of a session as its steps tell it. */
export interface StartedCommand {
  key: string;
  startedAtMs: number;
  /** When all of it was over; `null` while it runs. */
  overAtMs: number | null;
}

/** A start is told in whole seconds, and a step is written down about as its command starts. */
const SLACK_MS = 3_000;

/**
 * Which process each command of `started` runs as. A process starts no earlier than the step that asks for it, and later
 * where a person had to allow it, so each goes to the newest step before it that has none yet. O(commands x steps).
 */
export function commandsOfSteps(started: readonly StartedCommand[], running: readonly CommandLoad[]): ReadonlyMap<string, CommandLoad> {
  const of = new Map<string, CommandLoad>();
  for (const command of running.toSorted((a, b) => a.startedAtMs - b.startedAtMs)) {
    let newest: StartedCommand | null = null;
    for (const step of started) {
      const couldBe = step.startedAtMs <= command.startedAtMs + SLACK_MS && (step.overAtMs === null || step.overAtMs >= command.startedAtMs) && !of.has(step.key);
      if (couldBe && (newest === null || step.startedAtMs > newest.startedAtMs)) newest = step;
    }
    if (newest !== null) of.set(newest.key, command);
  }
  return of;
}
