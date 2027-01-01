import type { RunningTool } from '@/shared/lib/work-status/signals/running-board';

/** What a person started in a terminal by a press, which names it for as long as it runs. */
export interface Startable {
  /** What is typed at the prompt. */
  line: string;
  name: string;
  /** `null` for a command of the project. */
  agent: RunningTool | null;
  /** The ended session of another app whose conversation goes on in it. */
  goesOnWith?: string;
}

interface Held {
  program: Startable;
  hasRun: boolean;
  startedAtMs: number;
}

/** So long a shell without a program may still wait for the line; later it is one whose program is over, unseen between two looks. */
const LINE_ARRIVES_MS = 15_000;

/** The programs started so, by terminal. `runsProgram` answers `null` where the system does not say. */
export function createStartedPrograms(runsProgram: (terminal: string) => Promise<boolean | null>, now: () => number) {
  let programs: ReadonlyMap<string, Held> = new Map();
  const listeners = new Set<() => void>();
  function set(next: ReadonlyMap<string, Held>) {
    programs = next;
    for (const listener of listeners) listener();
  }
  const without = (terminal: string) => new Map([...programs].filter(([id]) => id !== terminal));

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    read: () => programs,
    start(terminal: string, program: Startable) {
      set(new Map(programs).set(terminal, { program, hasRun: false, startedAtMs: now() }));
    },
    forget(terminal: string) {
      if (programs.has(terminal)) set(without(terminal));
    },
    /** Asks once each whether it still runs. */
    async look() {
      await Promise.all([...programs].map(async ([id, asked]) => {
        const runs = await runsProgram(id);
        const held = programs.get(id);
        if (held?.program !== asked.program) return;
        if (runs === true && !held.hasRun) set(new Map(programs).set(id, { ...held, hasRun: true }));
        else if (runs === false && (held.hasRun || now() - held.startedAtMs > LINE_ARRIVES_MS)) set(without(id));
      }));
    },
  };
}

export type StartedPrograms = ReturnType<typeof createStartedPrograms>;
