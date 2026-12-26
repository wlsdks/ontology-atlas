import { describe, expect, it } from "vitest";

import type { WikiVerdictLike } from "@/features/library";
import type { UndoConversationChanges } from "@/shared/lib/agent-undo";

import { pagesToLookAt, pagesWrittenIn } from "./written-pages";

const verdict = (...codes: string[]): WikiVerdictLike => ({
  ok: codes.length === 0, firstProblem: codes[0] ?? null, firstProblemMessage: null, problemCount: codes.length, problems: codes.map((code) => ({ code, message: code })),
});
type Group = UndoConversationChanges["groups"][number];
const group = (turn: number, path: string, more: Partial<Group> = {}, file: Partial<Group["files"][number]> = {}): Group =>
  ({ id: `${turn}-${path}`, turn, undone: false, undoUnfinished: false, files: [{ path, change: "modified", heldBack: null, ...file }], ...more }) as Group;
const changesOf = (...groups: Group[]) => ({ groups, unrecorded: false, cutShort: null, cannotTell: [], changedByOthers: [] }) as unknown as UndoConversationChanges;
const lookAt = (paths: string[], changes: UndoConversationChanges | null, verdicts: Record<string, WikiVerdictLike>) => pagesToLookAt({
  written: { conversation: "c", paths }, changes, verdicts: new Map(Object.entries(verdicts)), knownPages: new Map(["wiki/a", "wiki/b", "wiki/answers/kept"].map((slug) => [slug, {}])),
});

describe("the pages a request wrote", () => {
  it("names a page without its source, and says that the undo reaches it", () => {
    const found = lookAt(["wiki/a.md", "wiki/b.md"], changesOf(group(1, "wiki/a.md"), group(1, "wiki/b.md")), { "wiki/a": verdict("citation-target-missing"), "wiki/b": verdict() });
    expect(found).toMatchObject([{ path: "wiki/a.md", canGoBack: true, isUnchecked: false }]);
  });

  it("says that nothing takes a page back where no undo has it", () => {
    expect(lookAt(["wiki/a.md"], null, { "wiki/a": verdict("uncited-fact") })).toMatchObject([{ canGoBack: false }]);
    expect(lookAt(["wiki/a.md"], changesOf(group(1, "wiki/a.md", {}, { heldBack: "edited" })), { "wiki/a": verdict("uncited-fact") })).toMatchObject([{ canGoBack: false }]);
  });

  it("finds a page that a command wrote, of the latest request alone, until it is taken back", () => {
    const verdicts = { "wiki/a": verdict("uncited-fact"), "wiki/b": verdict("uncited-fact") };
    expect(lookAt([], changesOf(group(1, "wiki/a.md"), group(2, "wiki/b.md")), verdicts).map(({ path }) => path)).toEqual(["wiki/b.md"]);
    expect(lookAt(["wiki/b.md"], changesOf(group(2, "wiki/b.md", { undone: true })), verdicts)).toEqual([]);
  });

  it("names a saved answer that was changed though it fits, and not one that was made", () => {
    const fits = { "wiki/answers/kept": verdict() };
    expect(lookAt([], changesOf(group(1, "wiki/answers/kept.md")), fits)).toMatchObject([{ isSavedAnswer: true }]);
    expect(lookAt([], changesOf(group(1, "wiki/answers/kept.md", {}, { change: "created" })), fits)).toEqual([]);
  });

  it("shows no page it could not check as fine, and leaves out what only the whole wiki lacks", () => {
    expect(lookAt(["wiki/a.md"], null, {})).toMatchObject([{ isUnchecked: true }]);
    expect(lookAt(["wiki/a.md"], null, { "wiki/a": verdict("orphan-page") })).toEqual([]);
  });

  it("reads from a turn the pages it wrote, without the log and what was refused", () => {
    const wrote = (id: string, file: string, status = "completed") => ({ kind: "tool", id, title: "Write", toolKind: "edit", status, rawInput: { file_path: `/vault/${file}`, content: "x" } });
    const events = [wrote("1", "wiki/a.md"), wrote("2", "wiki/a.md"), wrote("3", "wiki/_log.md"), wrote("4", "notes/b.md"), wrote("5", "wiki/b.md", "failed")];
    expect(pagesWrittenIn({ events } as unknown as Parameters<typeof pagesWrittenIn>[0], "/vault")).toEqual(["wiki/a.md"]);
  });
});
