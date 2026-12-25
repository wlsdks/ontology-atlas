/** The turns of the agent that runs inside the app: it has no program of its own, so Monitor lists it from here. */
export interface RunningTurn {
  /** The conversation, as its open card's key in `chatWaits` begins with. */
  conversation: string;
  agent: string | null;
  folder: string;
  startedAtMs: number;
  stop: () => void;
}

let turns: readonly RunningTurn[] = [];
const listeners = new Set<() => void>();

const isSame = (one: RunningTurn, other: RunningTurn | undefined) => one.conversation === other?.conversation
  && one.agent === other.agent && one.folder === other.folder && one.startedAtMs === other.startedAtMs;

export const runningTurns = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  read: () => turns,
  /** All that run now. Nobody is told when they are the same as before. */
  tell(next: readonly RunningTurn[]): void {
    if (next.length === turns.length && next.every((turn, at) => isSame(turn, turns[at]))) return;
    turns = next;
    for (const listener of listeners) listener();
  },
};
