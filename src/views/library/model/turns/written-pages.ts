import type { AcpTurnCompletion } from "@/features/acp-session";
import { acpStepResult, isRetainedAnswerPath, isWikiFolderCode, type WikiProblemLike, type WikiVerdictLike } from "@/features/library";
import type { UndoConversationChanges } from "@/shared/lib/agent-undo";
import { isWikiFurnitureSlug } from "@/shared/lib/library/wiki-page-schema";

import { turnToolEvents } from "./turn-tool-events";

/** The pages the last request over the person's own Claude Code wrote: nothing judged them before they were written. */
export interface WrittenPages {
  conversation: string;
  paths: readonly string[];
}

export interface PageToLookAt {
  path: string;
  slug: string;
  problems: readonly WikiProblemLike[];
  isSavedAnswer: boolean;
  /** The page is there and Atlas has no verdict on it. */
  isUnchecked: boolean;
  /** Whether the undo of the request reaches it. */
  canGoBack: boolean;
}

const isPage = (path: string): boolean => path.startsWith("wiki/") && path.endsWith(".md") && !isWikiFurnitureSlug(path.slice(0, -3));

export function pagesWrittenIn(completion: Pick<AcpTurnCompletion, "events">, vaultRoot: string): string[] {
  const written = turnToolEvents(completion).flatMap((event) => {
    const result = acpStepResult({ kind: "tool", ...event }, vaultRoot);
    if (result?.kind !== "write" || !result.isDone) return [];
    const path = result.ref.endsWith(".md") ? result.ref : `${result.ref}.md`;
    return isPage(path) ? [path] : [];
  });
  return [...new Set(written)];
}

/** What stands of the request's pages and does not fit the wiki, or replaced an answer the person kept. */
export function pagesToLookAt({ written, changes, verdicts, knownPages }: {
  written: WrittenPages;
  changes: UndoConversationChanges | null;
  verdicts: ReadonlyMap<string, WikiVerdictLike>;
  knownPages: ReadonlyMap<string, unknown>;
}): PageToLookAt[] {
  const groups = changes?.groups ?? [];
  const latestTurn = Math.max(...groups.map(({ turn }) => turn));
  const files = groups.filter(({ turn }) => turn === latestTurn).flatMap((group) => group.files.map((file) => ({ ...file, undone: group.undone })));
  const paths = new Set([...written.paths, ...files.map(({ path }) => path).filter(isPage)]);
  return [...paths].flatMap((path): PageToLookAt[] => {
    const slug = path.slice(0, -3);
    const own = files.filter((file) => file.path === path);
    if (!knownPages.has(slug) || (own.length > 0 && own.every(({ undone }) => undone))) return [];
    const verdict = verdicts.get(slug);
    const problems = (verdict?.problems ?? []).filter(({ code }) => !isWikiFolderCode(code));
    const isSavedAnswer = isRetainedAnswerPath(path) && !own.some(({ change }) => change === "created");
    if (verdict && problems.length === 0 && !isSavedAnswer) return [];
    return [{ path, slug, problems, isSavedAnswer, isUnchecked: !verdict, canGoBack: own.some(({ undone, heldBack }) => !undone && !heldBack) }];
  });
}
