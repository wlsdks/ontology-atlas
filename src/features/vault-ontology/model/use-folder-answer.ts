import { useMemo } from 'react';

import { heldFolderOf, useOpenFolderManifest, useVaultSessionIdentityScope } from '@/entities/vault-session';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { useHeldAnswer } from '@/shared/lib/open-vault/use-held-answer';

/** The answers of each revision, so a screen mounted again at the same one draws at once. */
const answersOfRevision = new WeakMap<OpenVaultIdentity, Map<string, unknown>>();

function remember(identity: OpenVaultIdentity, input: string, value: unknown): void {
  const answers = answersOfRevision.get(identity);
  if (answers) answers.set(input, value);
  else answersOfRevision.set(identity, new Map([[input, value]]));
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
 * `exact` tells them apart. `ask` runs once per revision; keep it stable (`useCallback`) over
 * everything it reads, and let its value carry what the positions in a reply point at, since the
 * next revision's lists are drawn before its answer.
 */
export function useFolderAnswerState<Value>(
  input: string | null,
  ask: (at: OpenVaultIdentity) => Promise<Value>,
  exact: string | null = input,
): FolderAnswer<Value> {
  const identity = heldFolderOf(useOpenFolderManifest())?.identity ?? null;
  const scope = useVaultSessionIdentityScope();
  const asking = useMemo(() => {
    if (exact === null || identity === null) return null;
    return async () => {
      const value = await ask(identity);
      remember(identity, exact, value);
      return value;
    };
  }, [exact, identity, ask]);
  const { held } = useHeldAnswer({ input, scope, ask: asking });
  if (input === null || exact === null) return { value: null, waiting: false };
  const known = identity ? answersOfRevision.get(identity) : undefined;
  if (known?.has(exact)) return { value: known.get(exact) as Value, waiting: false };
  const own = held?.input === input ? held : null;
  return { value: own?.status === 'answered' ? own.value : null, waiting: identity !== null && own === null };
}

/** The value of {@link useFolderAnswerState}, for a screen that draws the same while it waits and after a failure. */
export function useFolderAnswer<Value>(input: string | null, ask: (at: OpenVaultIdentity) => Promise<Value>): Value | null {
  return useFolderAnswerState(input, ask).value;
}
