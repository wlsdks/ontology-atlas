import { useEffect, useMemo, useRef, useState } from "react";

import type { LibraryUiModel } from "@/features/library";
import { useTimeout } from "@/shared/lib/scheduling/use-timeout";

import { dropWritingRun, useWritingRun } from "../../lib/compile/writing-run";
import { writingList, type WritingList } from "./writing-list";

/** An ended run's last page may still be on its way through the folder watch for this long. */
const LAST_PAGE_MS = 2_500;

export interface WritingScreen {
  list: WritingList;
  since: number;
  /** Sources of the folder this run was not sent that wait for a page. */
  more: number;
  /** Why the run ended, as the agent's program said it. */
  stopReason: string | null;
}

/**
 * The run the Sources home shows in place of its overview, or null. It stands while it writes and,
 * once ended, until the person opens anything from the home that showed it.
 */
export function useWritingList({ folder, model, homeShown }: {
  folder: string;
  model: Pick<LibraryUiModel, "sources" | "pagesBySlug">;
  /** The Sources home is what the reader draws. */
  homeShown: boolean;
}): WritingScreen | null {
  const run = useWritingRun(folder);
  const sources = useMemo(() => (run ? new Map(model.sources.map((row) => [row.path, row] as const)) : null), [model.sources, run]);
  const [waitedFor, setWaitedFor] = useState<number | null>(null);
  const endedAt = run?.end?.at ?? null;
  const hasWaited = endedAt !== null && waitedFor === endedAt;
  useTimeout(() => setWaitedFor(endedAt), endedAt === null || hasWaited ? null : { at: endedAt + LAST_PAGE_MS });
  const list = useMemo(() => {
    if (!run || !sources) return null;
    const now = writingList(run, sources, model.pagesBySlug, true);
    return hasWaited || run.end === null || now.left.length === 0 ? now : writingList(run, sources, model.pagesBySlug, false);
  }, [hasWaited, model.pagesBySlug, run, sources]);

  const sent = run?.sources;
  const more = useMemo(() => {
    const named = new Set(sent);
    return sent ? model.sources.filter((row) => row.needsCompile && !named.has(row.path)).length : 0;
  }, [model.sources, sent]);

  const seenEnd = useRef<string | null>(null);
  const isEnded = endedAt !== null;
  useEffect(() => {
    if (isEnded && homeShown) seenEnd.current = folder;
    else if (seenEnd.current !== null) {
      if (seenEnd.current === folder && isEnded) dropWritingRun(folder);
      seenEnd.current = null;
    }
  }, [folder, homeShown, isEnded]);

  // A run whose every source has left the folder has nothing to show.
  return run && list && list.rows.length > 0 ? { list, since: run.since, more, stopReason: run.end?.stopReason ?? null } : null;
}
