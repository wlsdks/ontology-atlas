import { useEffect, useSyncExternalStore } from 'react';

import { call } from '@/shared/lib/atlas-client/call';

import './conversation-calls';

/** Which agent programs have their conversations held by the app. One answer holds until the page is loaded again. */
type Told = { kind: 'asking' } | { kind: 'told'; programs: ReadonlySet<string> } | { kind: 'refused'; code: string };

const ASKING: Told = { kind: 'asking' };

let told: Told = ASKING;
let asked: Promise<void> | null = null;
const listeners = new Set<() => void>();

function tell(next: Told) {
  told = next;
  for (const listener of listeners) listener();
}

function askProgramsInApp(): Promise<void> {
  asked ??= call('agent_programs_in_app', {}).then((answer) => {
    if (answer.kind === 'ok') return tell({ kind: 'told', programs: new Set(answer.value.programs) });
    asked = null;
    tell({ kind: 'refused', code: answer.failure.code });
  });
  return asked;
}

const read = () => told;
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

function askAgain() {
  tell(ASKING);
  void askProgramsInApp();
}

/** Who holds the conversations of a program. `refused`: the app did not say, and one it holds may still run. */
export type HeldBy = { kind: 'asking' | 'app' | 'page' } | { kind: 'refused'; code: string; askAgain: () => void };

export function useHeldBy(runtimeId: string): HeldBy {
  const now = useSyncExternalStore(subscribe, read, read);
  useEffect(() => {
    void askProgramsInApp();
  }, []);
  if (now.kind === 'told') return { kind: now.programs.has(runtimeId) ? 'app' : 'page' };
  return now.kind === 'refused' ? { ...now, askAgain } : { kind: 'asking' };
}
