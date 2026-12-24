import { useCallback, useMemo } from "react";

import type { LibrarySourceRow } from "@/entities/docs-vault";

import { useCompileBatch, type CompileBatchState } from "../../lib/compile/use-compile-batch";
import type { ContinueBatch } from "./continue-batch";

/** sha256 by path, of the sources that could be read; null when none is to be sent. */
export type Digests = ReadonlyMap<string, string> | null;

/**
 * The one Compile press every door shares: `press` picks the next batch, `pressFor` takes the sources
 * a door names; both mark them in flight, `prepare` them and hand exactly those to `send`, which returns the number of
 * the agent's request, or null for a local turn. A `send` that answers false drops the batch at once, so
 * its rows do not stay running. `press` writes on the Sources home, which shows the run; a source's own door
 * leaves the reader where it is.
 */
export function useContinuePress({
  sources,
  folderKey,
  size,
  running,
  shown,
  eligible,
  prepare,
  send,
}: {
  sources: readonly LibrarySourceRow[];
  folderKey: string | null;
  size?: number;
  running: boolean;
  /** Whether the band or the Compile popover draws the batch; while neither does, nothing is picked. */
  shown?: boolean;
  eligible?: (row: LibrarySourceRow) => boolean;
  /** Reads what the request says about the batch; false when the press no longer stands. */
  prepare: (batch: readonly LibrarySourceRow[]) => Promise<Digests | false>;
  send: (batch: readonly LibrarySourceRow[], onHome: boolean, digests: Digests) => number | null | false;
}): {
  compileBatch: CompileBatchState;
  continueBatch: ContinueBatch;
  press: () => void;
  pressFor: (rows: readonly LibrarySourceRow[], onHome?: boolean) => void;
} {
  const compileBatch = useCompileBatch({ sources, folderKey, size, running, shown, eligible });
  const { begin, sentAs, finish, targets, inFlight, rest, returned } = compileBatch;
  const pressFor = useCallback(
    async (rows?: readonly LibrarySourceRow[], onHome = false) => {
      const batch = begin(rows);
      if (batch.length === 0) return;
      const digests = await prepare(batch);
      // Named in the tick it is sent, so the agent never takes a request the batch does not know yet.
      const request = digests !== false && send(batch, onHome, digests);
      if (request === false) finish();
      else sentAs(request);
    },
    [begin, finish, prepare, send, sentAs],
  );
  const press = useCallback(() => void pressFor(undefined, true), [pressFor]);
  const continueBatch = useMemo(
    () => ({ next: targets, running: inFlight, rest, returned, start: press }),
    [inFlight, press, rest, returned, targets],
  );
  return { compileBatch, continueBatch, press, pressFor: useCallback((rows, onHome) => void pressFor(rows, onHome), [pressFor]) };
}
