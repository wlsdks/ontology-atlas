/**
 * What a feature may read of the agent work this app session runs, without knowing the feature that runs it. The run
 * store fits it by its shape; `attention-sources.test.ts` drives the real run model through it.
 */
export interface ObservedCheckRun {
  id: number;
  folder: string;
  agent: string;
  phase: string;
  startedAt: number;
  endedAt: number | null;
}

interface ObservedTurnRun extends ObservedCheckRun {
  folderName: string;
  /** The open permission request; `since` is new for each ask, so it tells two asks of one turn apart. */
  ask: { since: number } | null;
}

export interface ObservedMappingRun extends ObservedCheckRun {
  folderName: string;
  stopReason: string | null;
  requestsSent: number;
}

export type ObservedSeatRun =
  | { kind: 'check'; run: ObservedCheckRun }
  | { kind: 'turn'; run: ObservedTurnRun }
  | { kind: 'mapping'; run: ObservedMappingRun }
  | { kind: 'scheduled'; run: unknown }
  | { kind: 'meaning'; run: unknown };

export interface ObservedRuns {
  runs: ReadonlyMap<string, ObservedSeatRun>;
  /** The folder the session last entered; a check run of another folder was ended by the switch. */
  folder: string | null;
}

export interface ObservedRunsStore {
  subscribe: (listener: () => void) => () => void;
  read: () => ObservedRuns;
  readServer: () => ObservedRuns;
}
