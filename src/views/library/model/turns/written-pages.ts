import type { TalkTurnCompletion } from "@/features/agent-talk";
import { cannotTellOfRequest, filesOfRequest, splitRequests, type RequestStart } from "@/features/agent-undo";
import { agentStepResult, isRetainedAnswerPath, isWikiFolderCode, type WikiProblemLike, type WikiVerdictLike } from "@/features/library";
import type { UndoConversationChanges } from "@/shared/lib/agent-undo";
import { isWikiFurnitureSlug } from "@/shared/lib/library/wiki-page-schema";

import { turnToolEvents } from "./turn-tool-events";

/** The pages the last request over the person's own Claude Code wrote: nothing judged them before they were written. */
export interface WrittenPages {
  conversation: string;
  paths: readonly string[];
  /** The slugs of the wiki as the request began. */
  before: ReadonlySet<string>;
}

/** What the changes of the conversation say, and where in them the request began. */
export interface RequestUndo {
  changes: UndoConversationChanges | null;
  /** `null` where nobody saw it begin: then nothing of the list is called the request's. */
  start: RequestStart | null;
}

/** `by-itself`: a press of its own in the list. `not-told`: the list is not read, or not known to be the request's. */
export type WayBack = "with-the-request" | "by-itself" | "none" | "not-told";

export interface PageToLookAt {
  path: string;
  slug: string;
  problems: readonly WikiProblemLike[];
  isSavedAnswer: boolean;
  /** Nothing stands there, or what stands there is no page any more. */
  isGone: boolean;
  /** The page is there and Atlas has no verdict on it. */
  isUnchecked: boolean;
  wayBack: WayBack;
}

export interface PagesToLookAt {
  pages: readonly PageToLookAt[];
  /** The undo of the request reaches every file it changed, not only these. */
  undoesAll: boolean;
}

const isPage = (path: string): boolean => path.startsWith("wiki/") && path.endsWith(".md") && !isWikiFurnitureSlug(path.slice(0, -3));

export function pagesWrittenIn(completion: Pick<TalkTurnCompletion, "events">, vaultRoot: string): string[] {
  const written = turnToolEvents(completion).flatMap((event) => {
    const result = agentStepResult({ kind: "tool", ...event }, vaultRoot);
    if (result?.kind !== "write" || !result.isDone) return [];
    const path = result.ref.endsWith(".md") ? result.ref : `${result.ref}.md`;
    return isPage(path) ? [path] : [];
  });
  return [...new Set(written)];
}

interface ChangedFile {
  path: string;
  isNew: boolean;
  /** The request made it and took it away again. */
  isNoLoss: boolean;
  undone: boolean;
  wayBack: WayBack;
}

/** O(files the request changed). */
function changedFilesOf({ changes, start }: RequestUndo): Map<string, ChangedFile> {
  const files = new Map<string, ChangedFile>();
  if (changes === null) return files;
  const { latest } = splitRequests(changes.groups, start);
  for (const { path, change, undone, heldBack } of filesOfRequest(latest)) {
    files.set(path, { path, isNew: change === "created", isNoLoss: change === "madeAndRemoved", undone, wayBack: heldBack ? "none" : "with-the-request" });
  }
  for (const { path, change, undone, heldBack } of cannotTellOfRequest(changes, start, latest)) {
    const told = files.get(path);
    files.set(path, {
      path,
      isNew: change === "created" || (told?.isNew ?? false),
      isNoLoss: false,
      undone: undone && (told?.undone ?? true),
      wayBack: undone ? told?.wayBack ?? "by-itself" : heldBack ? "none" : "by-itself",
    });
  }
  return files;
}

/** The pages the request wrote or removed, as its steps and the list of its changes tell. */
export const pathsOfRequest = (written: WrittenPages, undo: RequestUndo): string[] =>
  [...new Set([...written.paths, ...[...changedFilesOf(undo).keys()].filter(isPage)])];

/** What the request left that does not fit the wiki, is no page any more, or replaced an answer the person kept. */
export function pagesToLookAt({ written, undo, verdicts, knownPages, gone }: {
  written: WrittenPages;
  undo: RequestUndo;
  verdicts: ReadonlyMap<string, WikiVerdictLike>;
  knownPages: ReadonlyMap<string, unknown>;
  /** Of the paths that are not known: those where no page stands. One in neither is still being looked at. */
  gone: ReadonlySet<string>;
}): PagesToLookAt {
  const files = changedFilesOf(undo);
  const isListRead = undo.changes !== null && undo.start !== null;
  const pages = pathsOfRequest(written, undo).flatMap((path): PageToLookAt[] => {
    const slug = path.slice(0, -3);
    const file = files.get(path);
    const isGone = gone.has(path) && !knownPages.has(slug);
    if ((!knownPages.has(slug) && !isGone) || file?.undone || (isGone && file?.isNoLoss)) return [];
    const verdict = verdicts.get(slug);
    const problems = isGone ? [] : (verdict?.problems ?? []).filter(({ code }) => !isWikiFolderCode(code));
    const isSavedAnswer = isRetainedAnswerPath(path) && (file ? !file.isNew : written.before.has(slug));
    if (!isGone && verdict && problems.length === 0 && !isSavedAnswer) return [];
    return [{ path, slug, problems, isSavedAnswer, isGone, isUnchecked: !isGone && !verdict, wayBack: file?.wayBack ?? (isListRead ? "none" : "not-told") }];
  });
  const isReached = ({ undone, wayBack }: ChangedFile) => undone || wayBack === "with-the-request";
  return { pages, undoesAll: written.paths.every((path) => files.has(path)) && [...files.values()].every(isReached) };
}
