import { useEffect, useSyncExternalStore } from 'react';

import { call } from '@/shared/lib/atlas-client/call';

import './conversation-calls';

const NONE: ReadonlySet<string> = new Set();

/** The agent programs whose conversations the app holds; `null` until it told. One answer holds until the page is loaded again. */
let told: ReadonlySet<string> | null = null;
let asked: Promise<void> | null = null;
const listeners = new Set<() => void>();

export function askProgramsInApp(): Promise<void> {
  asked ??= call('agent_programs_in_app', {}).then((answer) => {
    // Unanswered, the page holds each itself, as it always could.
    told = answer.kind === 'ok' ? new Set(answer.value.programs) : NONE;
    for (const listener of listeners) listener();
  });
  return asked;
}

const read = () => told;
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Whether the app holds the conversations of this program; `null` until that is known. */
export function useIsInApp(runtimeId: string): boolean | null {
  const programs = useSyncExternalStore(subscribe, read, read);
  useEffect(() => {
    void askProgramsInApp();
  }, []);
  return programs && programs.has(runtimeId);
}
