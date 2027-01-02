export type AgentInstall =
  /** Its terminal opens. */
  | { is: 'opens' }
  | { is: 'runs'; terminal: string }
  /** It is on this computer now, and nobody was told yet. */
  | { is: 'came' }
  /** Nothing runs for it any more, and the agent is still not found. */
  | { is: 'cameToNothing' };

export interface AgentInstallParts {
  /** Types the line in a new terminal of the project; `null` where none opened. */
  type: (project: string, line: string, tabName: string) => Promise<string | null>;
  /** The agents that are on this computer now. */
  here: () => Promise<ReadonlySet<string>>;
  isOver: (terminal: string) => Promise<boolean>;
}

/** The agents a person had installed from a new task, by agent: closing the list or leaving the screen forgets none. */
export function createAgentInstalls({ type, here, isOver }: AgentInstallParts) {
  let installs: Readonly<Record<string, AgentInstall>> = {};
  const listeners = new Set<() => void>();
  function set(next: typeof installs) {
    installs = next;
    for (const listener of listeners) listener();
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    read: () => installs,
    async start(project: string, agent: string, { line, name }: { line: string; name: string }) {
      const before = installs[agent]?.is;
      if (before === 'opens' || before === 'runs') return;
      set({ ...installs, [agent]: { is: 'opens' } });
      const terminal = await type(project, line, name);
      set({ ...installs, [agent]: terminal === null ? { is: 'cameToNothing' } : { is: 'runs', terminal } });
    },
    /** The person was told how it went. */
    forget(agent: string) {
      const { [agent]: _told, ...others } = installs;
      set(others);
    },
    /** Looks at those that run. */
    async look(): Promise<void> {
      const running = Object.entries(installs).flatMap(([agent, install]) => (install.is === 'runs' ? [[agent, install.terminal] as const] : []));
      if (running.length === 0) return;
      // First: one that ends between the two questions is found by the next look.
      const over = new Set((await Promise.all(running.map(async ([agent, terminal]) => ((await isOver(terminal)) ? [agent] : [])))).flat());
      const found = await here();
      for (const [agent] of running) {
        if (found.has(agent)) set({ ...installs, [agent]: { is: 'came' } });
        else if (over.has(agent)) set({ ...installs, [agent]: { is: 'cameToNothing' } });
      }
    },
  };
}
