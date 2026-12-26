import { describe, expect, it } from "vitest";

import type { RequestStart } from "@/features/agent-undo";
import type { WikiVerdictLike } from "@/features/library";
import type { UndoConversationChanges } from "@/shared/lib/agent-undo";

import { pagesToLookAt, pagesWrittenIn } from "./written-pages";

const verdict = (...codes: string[]): WikiVerdictLike => ({
  ok: codes.length === 0, firstProblem: codes[0] ?? null, firstProblemMessage: null, problemCount: codes.length, problems: codes.map((code) => ({ code, message: code })),
});
type Group = UndoConversationChanges["groups"][number];
type CannotTell = UndoConversationChanges["cannotTell"][number];
const group = (turn: number, path: string, more: Partial<Group> = {}, file: Partial<Group["files"][number]> = {}): Group =>
  ({ id: `${turn}-${path}-${file.change ?? ""}`, turn, undone: false, undoUnfinished: false, files: [{ path, change: "modified", heldBack: null, ...file }], ...more }) as Group;
const byCommand = (turn: number, path: string, more: Partial<CannotTell> = {}): CannotTell =>
  ({ id: `c${turn}-${path}`, turn, undone: false, path, change: "modified", heldBack: null, why: "since-a-command", before: { kind: "no-file" }, after: { kind: "no-file" }, ...more });
const changesOf = (groups: Group[], cannotTell: CannotTell[] = []) => ({ groups, unrecorded: false, cutShort: null, cannotTell, changedByOthers: [] }) as unknown as UndoConversationChanges;

const AT_THE_BEGIN: RequestStart = { groups: new Set(), cannotTell: new Set(), unrecorded: false };
const KNOWN = ["wiki/a", "wiki/b", "wiki/answers/kept"];
interface Asked { paths?: string[]; changes?: UndoConversationChanges | null; verdicts?: Record<string, WikiVerdictLike>; start?: RequestStart | null; before?: string[]; known?: string[]; gone?: string[] }
const lookAt = ({ paths = [], changes = null, verdicts = {}, start = AT_THE_BEGIN, before = KNOWN, known = KNOWN, gone = [] }: Asked) => pagesToLookAt({
  written: { conversation: "c", paths, before: new Set(before) }, undo: { changes, start }, verdicts: new Map(Object.entries(verdicts)), knownPages: new Map(known.map((slug) => [slug, {}])), gone: new Set(gone),
});
const FAULTY = { "wiki/a": verdict("uncited-fact"), "wiki/b": verdict("uncited-fact") };

describe("the pages a request wrote", () => {
  it("names a page without its source, and says that the undo reaches it", () => {
    const { pages } = lookAt({ paths: ["wiki/a.md", "wiki/b.md"], changes: changesOf([group(1, "wiki/a.md"), group(1, "wiki/b.md")]), verdicts: { "wiki/a": verdict("citation-target-missing"), "wiki/b": verdict() } });
    expect(pages).toMatchObject([{ path: "wiki/a.md", wayBack: "with-the-request", isUnchecked: false }]);
  });

  it("finds a page that a command wrote, until it is taken back", () => {
    const written = (undone: boolean) => lookAt({ changes: changesOf([], [byCommand(2, "wiki/b.md", { undone })]), verdicts: FAULTY });
    expect(written(false)).toMatchObject({ pages: [{ path: "wiki/b.md", wayBack: "by-itself" }], undoesAll: false });
    expect(written(true).pages).toEqual([]);
    expect(lookAt({ paths: ["wiki/b.md"], changes: changesOf([group(2, "wiki/b.md", { undone: true })]), verdicts: FAULTY }).pages).toEqual([]);
  });

  it("takes no change of an earlier request for one of its own, also where it changed nothing itself", () => {
    const earlier = changesOf([group(1, "wiki/a.md")], [byCommand(1, "wiki/b.md")]);
    const start: RequestStart = { groups: new Set(["1-wiki/a.md-"]), cannotTell: new Set(["c1-wiki/b.md"]), unrecorded: false };
    expect(lookAt({ changes: earlier, verdicts: FAULTY, start }).pages).toEqual([]);
    expect(lookAt({ changes: earlier, verdicts: FAULTY, start: null }).pages).toEqual([]);
    const both = changesOf([...earlier.groups, group(2, "wiki/b.md")]);
    expect(lookAt({ changes: both, verdicts: FAULTY, start }).pages.map(({ path }) => path)).toEqual(["wiki/b.md"]);
  });

  it("shows no page it could not check as fine, and leaves out what only the whole wiki lacks", () => {
    expect(lookAt({ paths: ["wiki/a.md"] }).pages).toMatchObject([{ isUnchecked: true }]);
    expect(lookAt({ paths: ["wiki/a.md"], verdicts: { "wiki/a": verdict("orphan-page") } }).pages).toEqual([]);
  });

  it("reads from a turn the pages it wrote, without the log and what was refused", () => {
    const wrote = (id: string, file: string, status = "completed") => ({ kind: "tool", id, title: "Write", toolKind: "edit", status, rawInput: { file_path: `/vault/${file}`, content: "x" } });
    const events = [wrote("1", "wiki/a.md"), wrote("2", "wiki/a.md"), wrote("3", "wiki/_log.md"), wrote("4", "notes/b.md"), wrote("5", "wiki/b.md", "failed")];
    expect(pagesWrittenIn({ events } as unknown as Parameters<typeof pagesWrittenIn>[0], "/vault")).toEqual(["wiki/a.md"]);
  });
});

describe("a page that is no longer one", () => {
  const known = ["wiki/a"];
  const removed = changesOf([group(1, "wiki/answers/kept.md", {}, { change: "deleted" })]);

  it("is named where the request deleted, moved or turned it into something else, a saved answer as one", () => {
    expect(lookAt({ changes: removed, known, gone: ["wiki/answers/kept.md"] }).pages).toMatchObject([{ path: "wiki/answers/kept.md", isGone: true, isSavedAnswer: true, isUnchecked: false }]);
    const moved = changesOf([], [byCommand(1, "wiki/b.md", { change: "deleted" })]);
    expect(lookAt({ changes: moved, known, gone: ["wiki/b.md"] }).pages).toMatchObject([{ path: "wiki/b.md", isGone: true, isSavedAnswer: false, wayBack: "by-itself" }]);
    expect(lookAt({ paths: ["wiki/b.md"], known, gone: ["wiki/b.md"] }).pages).toMatchObject([{ path: "wiki/b.md", isGone: true }]);
  });

  it("is not called gone while the disk was not asked, once it is back, nor where the request made it itself", () => {
    expect(lookAt({ changes: removed, known }).pages).toEqual([]);
    const back = changesOf([group(1, "wiki/answers/kept.md", { undone: true }, { change: "deleted" })]);
    expect(lookAt({ changes: back, known, gone: ["wiki/answers/kept.md"] }).pages).toEqual([]);
    const madeAndRemoved = changesOf([group(1, "wiki/new.md", {}, { change: "created" }), group(1, "wiki/new.md", {}, { change: "deleted" })]);
    expect(lookAt({ changes: madeAndRemoved, known, gone: ["wiki/new.md"] }).pages).toEqual([]);
  });
});

describe("an answer the person saved", () => {
  const verdicts = { "wiki/answers/kept": verdict() };
  const path = "wiki/answers/kept.md";

  it("is named once it changed, though it fits", () => {
    expect(lookAt({ changes: changesOf([group(1, path)]), verdicts }).pages).toMatchObject([{ isSavedAnswer: true }]);
    expect(lookAt({ paths: [path], verdicts }).pages).toMatchObject([{ isSavedAnswer: true }]);
  });

  it("is none that the request made, whether the list says so or the wiki had none before", () => {
    expect(lookAt({ changes: changesOf([group(1, path, {}, { change: "created" }), group(1, path)]), verdicts }).pages).toEqual([]);
    expect(lookAt({ paths: [path], verdicts, before: [] }).pages).toEqual([]);
  });
});

describe("what takes a page back", () => {
  const paths = ["wiki/a.md"];
  const wayBackOf = (changes: UndoConversationChanges | null, start?: RequestStart | null) => {
    const { pages: [page], undoesAll } = lookAt({ paths, changes, verdicts: FAULTY, start });
    return [page?.wayBack, undoesAll];
  };

  it("is not told before the list is read, nor where nobody saw the request begin", () => {
    expect(wayBackOf(null)).toEqual(["not-told", false]);
    expect(wayBackOf(changesOf([group(1, "wiki/a.md")]), null)).toEqual(["not-told", false]);
  });

  it("is nothing where the list has no such change, or the newest that stands cannot go back", () => {
    expect(wayBackOf(changesOf([]))).toEqual(["none", false]);
    expect(wayBackOf(changesOf([group(1, "wiki/a.md"), group(1, "wiki/a.md", { id: "later" }, { heldBack: "edited" })]))).toEqual(["none", false]);
    expect(wayBackOf(changesOf([group(1, "wiki/a.md"), group(1, "wiki/a.md", { id: "later", undone: true }, { heldBack: "edited" })]))).toEqual(["with-the-request", true]);
  });

  it("is all of the request only where every file of it can go back, a note outside the wiki too", () => {
    const page = group(1, "wiki/a.md");
    expect(wayBackOf(changesOf([page, group(1, "notes/n.md")]))).toEqual(["with-the-request", true]);
    expect(wayBackOf(changesOf([page, group(1, "notes/n.md", {}, { heldBack: "edited" })]))).toEqual(["with-the-request", false]);
    expect(wayBackOf(changesOf([page], [byCommand(1, "notes/n.md")]))).toEqual(["with-the-request", false]);
    expect(wayBackOf(changesOf([page], [byCommand(1, "notes/n.md", { undone: true })]))).toEqual(["with-the-request", true]);
  });
});
