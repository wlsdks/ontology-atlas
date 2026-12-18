import { useMemo } from 'react';

import { heldFolderOf, useOpenFolderManifest, useVaultSessionIdentityScope } from '@/entities/vault-session';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { useHeldAnswer } from '@/shared/lib/open-vault/use-held-answer';

interface AskedOfRevision {
  /** A screen mounted again at the same revision draws its answer at once. */
  answered: Map<string, unknown>;
  /** Still on their way: a second screen waits for the same one. */
  asked: Map<string, Promise<unknown>>;
}

const ofRevision = new WeakMap<OpenVaultIdentity, AskedOfRevision>();

/** Asks once per revision, however many screens want the answer; one that failed may be asked again. */
function askOnce<Value>(identity: OpenVaultIdentity, exact: string, ask: (at: OpenVaultIdentity) => Promise<Value>): Promise<Value> {
  let of = ofRevision.get(identity);
  if (!of) ofRevision.set(identity, (of = { answered: new Map(), asked: new Map() }));
  const { answered, asked } = of;
  const shared = asked.get(exact);
  if (shared) return shared as Promise<Value>;
  const answer = ask(identity).then((value) => {
    answered.set(exact, value);
    return value;
  });
  asked.set(exact, answer);
  const settled = () => void asked.delete(exact);
  answer.then(settled, settled);
  return answer;
}

export interface FolderAnswer<Value> {
  value: Value | null;
  /** Rust has been asked and nothing can be drawn yet: neither an answer nor a failure. */
  waiting: boolean;
}

/**
 * What Rust answers about the open folder for `input`: `null` until the first answer, and after a
 * failure. A save keeps the last answer drawn until the next revision's arrives; another input or
 * another folder starts with none, so nothing is ever read as the answer to a question it did not
 * answer.
 *
 * `input` names what is asked about, `null` asks nothing. Where the last answer may stand in while
 * another way of asking is out, as one order of a list for another, the ways share an `input` and
 * `exact` tells them apart. `ask` runs once per revision for every screen with the same `exact`, so
 * that names all it asks; keep it stable (`useCallback`) over everything it reads, and let its value
 * carry what the positions in a reply point at, since the next revision's lists are drawn before its
 * answer.
 *
 * Give `isShown` false while nothing draws the answer: a save then asks nothing, and the surface
 * opens on the last answer it had.
 */
export function useFolderAnswerState<Value>(
  input: string | null,
  ask: (at: OpenVaultIdentity) => Promise<Value>,
  exact: string | null = input,
  isShown = true,
): FolderAnswer<Value> {
  const identity = heldFolderOf(useOpenFolderManifest())?.identity ?? null;
  const scope = useVaultSessionIdentityScope();
  const asking = useMemo(() => {
    if (exact === null || identity === null || !isShown) return null;
    return () => askOnce(identity, exact, ask);
  }, [exact, identity, ask, isShown]);
  const { held } = useHeldAnswer({ input, scope, ask: asking });
  if (input === null || exact === null) return { value: null, waiting: false };
  const known = identity ? ofRevision.get(identity)?.answered : undefined;
  if (known?.has(exact)) return { value: known.get(exact) as Value, waiting: false };
  const own = held?.input === input ? held : null;
  return { value: own?.status === 'answered' ? own.value : null, waiting: identity !== null && own === null };
}

/** The value of {@link useFolderAnswerState}, for a screen that draws the same while it waits and after a failure. */
export function useFolderAnswer<Value>(input: string | null, ask: (at: OpenVaultIdentity) => Promise<Value>, isShown = true): Value | null {
  return useFolderAnswerState(input, ask, input, isShown).value;
}
