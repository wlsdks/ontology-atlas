import { useEffect, useState } from "react";

import type { ListedRefs, RefFork } from "@/shared/contract/git-history";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { forkOfRef } from "@/shared/lib/git/repository/refs";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";

/** `fork` is `null` where the repository has no default branch. */
export interface ForkRead {
  fork: RefFork | null;
}

/**
 * Where the commits from `hash` left the default branch, read again with `refs`. `read` is `null` until an answer is known,
 * and `isAnswered` also once it came to nothing: what waits for it goes on without.
 */
export function useFork(vaultPath: string, hash: string | null, refs: ListedRefs | null): { read: ForkRead | null; isAnswered: boolean } {
  const [read, setRead] = useArrivalMemory<ForkRead | null>(hash === null ? null : `${vaultPath}:git-fork:${hash}`, null);
  const [failedOn, setFailedOn] = useState<string | null>(null);
  useEffect(() => {
    if (hash === null || refs === null) return undefined;
    let isOver = false;
    forkOfRef(vaultPath, hash).then(
      (fork) => {
        if (!isOver) setRead({ fork });
      },
      (error: unknown) => {
        reportWebviewError("unhandledrejection", error);
        if (!isOver) setFailedOn(hash);
      },
    );
    return () => {
      isOver = true;
    };
  }, [vaultPath, hash, refs, setRead]);
  return { read: hash === null ? null : read, isAnswered: hash === null || read !== null || failedOn === hash };
}
