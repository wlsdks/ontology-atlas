import { useCallback, useEffect, useEffectEvent, useState } from "react";

import { followGitAccounts } from "@/shared/lib/git/accounts";
import { gitIdentity, gitIdentitySet, gitIdentityUndo, type GitIdentity, type GitSettingsElsewhere } from "@/shared/lib/git/repository/identity";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";

export interface NameWords {
  name: string;
  email: string;
}

/** What setting a name came to; `set` can be undone, and `notUndone` is why the last try did not. */
export type NameSaid =
  | { kind: "set"; undo: number; notUndone?: unknown }
  | ({ kind: "elsewhere" } & GitSettingsElsewhere)
  | { kind: "failed"; error: unknown };

/** The commit form, the bar and Settings can stand at once, each with this name. */
const standingElsewhere = new Set<(vaultPath: string, identity: GitIdentity) => void>();

/** The name the next commit carries: read on arrival, on focus and whenever `HEAD` moves, since a terminal may set it. */
export function useCommitName(vaultPath: string, head: string | null | undefined) {
  const [identity, setIdentity] = useArrivalMemory<GitIdentity | null>(`${vaultPath}:git-identity`, null);
  const standing: NameWords = { name: identity?.name ?? "", email: identity?.email ?? "" };
  /** `null` while the two fields are closed or untouched. */
  const [draft, setDraft] = useArrivalMemory<NameWords | null>(
    `${vaultPath}:git-identity-draft`,
    null,
    (words) => words !== null && (words.name !== standing.name || words.email !== standing.email),
  );
  const [said, setSaid] = useArrivalMemory<NameSaid | null>(`${vaultPath}:git-identity-said`, null);
  const [isSetting, setSetting] = useState(false);

  const read = useCallback(
    () =>
      gitIdentity(vaultPath).then(
        (answer) => {
          if (answer) setIdentity(answer);
        },
        (error: unknown) => reportWebviewError("unhandledrejection", error),
      ),
    [vaultPath, setIdentity],
  );
  const readNow = useEffectEvent(() => void read());
  useEffect(() => {
    readNow();
    const inFront = () => readNow();
    window.addEventListener("focus", inFront);
    // Another account chosen for the repository is another name on its commits.
    const stop = followGitAccounts(inFront);
    return () => {
      window.removeEventListener("focus", inFront);
      stop();
    };
  }, [vaultPath, head]);

  useEffect(() => {
    const hear = (vault: string, now: GitIdentity) => {
      if (vault === vaultPath) setIdentity(now);
    };
    standingElsewhere.add(hear);
    return () => void standingElsewhere.delete(hear);
  }, [vaultPath, setIdentity]);
  const land = (now: GitIdentity) => {
    setIdentity(now);
    for (const tell of standingElsewhere) tell(vaultPath, now);
  };

  const act = async (run: () => Promise<NameSaid | null>): Promise<boolean> => {
    if (isSetting) return false;
    setSetting(true);
    const came = await run().catch((error: unknown): NameSaid => ({ kind: "failed", error }));
    setSaid(came);
    setSetting(false);
    return came?.kind === "set";
  };

  return {
    identity,
    isMissing: identity !== null && !(identity.name && identity.email),
    words: draft ?? standing,
    isChanging: draft !== null,
    /** Another name stands typed than the one a commit would carry now. */
    isUnset: draft !== null && (draft.name !== standing.name || draft.email !== standing.email),
    isSetting,
    said,
    read,
    change: () => {
      setSaid(null);
      setDraft(standing);
    },
    write: setDraft,
    /** The next act: what the last one said is over. */
    forgetSaid: () => setSaid(null),
    cancel: () => {
      setSaid(null);
      setDraft(null);
    },
    /** Whether it was written. */
    set: () =>
      act(async () => {
        const answer = await gitIdentitySet(vaultPath, draft ?? standing);
        if (!answer) return null;
        if (answer.state === "elsewhere") return { kind: "elsewhere", file: answer.file, why: answer.why };
        land(answer.identity);
        setDraft(null);
        return { kind: "set", undo: answer.undo };
      }),
    undo: (undo: number) =>
      act(async () => {
        try {
          const answer = await gitIdentityUndo(vaultPath, undo);
          if (answer) land(answer);
          return null;
        } catch (error) {
          return { kind: "set", undo, notUndone: error };
        }
      }),
  };
}

export type CommitName = ReturnType<typeof useCommitName>;
