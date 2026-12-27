import { useCallback, useEffect, useRef, useState } from 'react';

import { announceAgentRuntimesChanged, onAgentRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

import { clearingErrorOf, isRefusal } from './clearing-error';
import { removeSetup, removeSignIn, setupPlan, type RemovedSetup, type SetupPlan } from './kept-setup';
import { forgetRefusal, setRemoveError, useRemoveError } from './remove-error';
import { useKeychainWait } from './use-keychain-wait';

/** All that Atlas holds for an agent, or its sign-in alone. */
export type Removal = 'setup' | 'signIn';

const REMOVES = { setup: removeSetup, signIn: removeSignIn };

/** What Atlas still holds for an agent from when it installed one, and the presses that take it away. */
export function useAgentRemoval(runtimeId: string) {
  const [plan, setPlan] = useState<SetupPlan | null>(null);
  const [isRemoving, setRemoving] = useState(false);
  const [removed, setRemoved] = useState<RemovedSetup | null>(null);
  const error = useRemoveError(runtimeId);
  const lastRead = useRef(0);

  const read = useCallback(async () => {
    const mine = (lastRead.current += 1);
    const now = await setupPlan(runtimeId).catch((raw: unknown) => {
      reportWebviewError('unhandledrejection', raw);
      return null;
    });
    if (mine === lastRead.current) setPlan(now);
  }, [runtimeId]);
  useEffect(() => {
    void read();
    const stop = onAgentRuntimesChanged(() => void read());
    return () => {
      stop();
      lastRead.current += 1;
      forgetRefusal(runtimeId);
    };
  }, [read, runtimeId]);

  const holdsSignIn = plan !== null && plan.facts.removes.signIn !== 'none';
  const remove = async (what: Removal) => {
    setRemoving(true);
    setRemoved(null);
    setRemoveError(runtimeId, null);
    let isRefused = false;
    try {
      setRemoved(await REMOVES[what](runtimeId));
    } catch (raw) {
      const why = clearingErrorOf(raw);
      isRefused = isRefusal(why);
      setRemoveError(runtimeId, { ...why, signInWent: holdsSignIn });
    }
    // Every screen looks again for what is here, this one with them.
    if (!isRefused) announceAgentRuntimesChanged();
    setRemoving(false);
  };

  return { plan, isRemoving, removed, error, waitsForKeychain: useKeychainWait(isRemoving && holdsSignIn), remove: (what: Removal) => void remove(what) };
}
