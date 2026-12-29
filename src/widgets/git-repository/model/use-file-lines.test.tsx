import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { GitFileLines } from "@/shared/lib/git/repository/changes";

import { isAwaited, isStale } from "./file-lines";
import type { PaneFile } from "./pane-file";
import { forgetRead, readFiles, settleReadings, tellFilesMoved } from "./read-files";
import { useFileLines } from "./use-file-lines";

const git = vi.hoisted(() => ({ lines: vi.fn() }));
vi.mock("@/shared/lib/git/repository/changes", async (importOriginal) => ({ ...(await importOriginal<object>()), gitFileLines: git.lines }));

const REPO = "/repo";
/** What Rust would find: the state of each changed file. */
let disk: Record<string, string>;
const file = (path: string): PaneFile => ({
  path, oldPath: null, change: "modified", stamp: disk[path] ?? null, added: 1, removed: 0, folded: false, hasLines: true, isSecret: false, row: null,
});
const answered = (path: string): GitFileLines =>
  disk[path]
    ? { path, stamp: disk[path], changed: 1, shown: 1, content: { form: "lines", lines: [] } }
    : { path, stamp: null, changed: null, shown: 0, content: { form: "none", why: "unreadable" } };

beforeEach(() => {
  disk = { a: "one", b: "one" };
  // Every look at the clock is a moment later, so a list is never read in the moment lines landed.
  let nowMs = 0;
  vi.spyOn(Date, "now").mockImplementation(() => (nowMs += 1));
  git.lines.mockReset().mockImplementation(async (_: string, { paths }: { paths: string[] }) => paths.map(answered));
});

afterEach(() => {
  readFiles.change(REPO, { files: new Map(), endedAtMs: new Map(), isMoved: false, committed: new Set() });
  vi.restoreAllMocks();
});

function open() {
  const page = renderHook(({ readAtMs }) => useFileLines(REPO, null, readAtMs), { initialProps: { readAtMs: 0 } });
  const lines = () => page.result.current;
  /** The list is read again; the pane draws its files a moment later. */
  const read = async () => {
    page.rerender({ readAtMs: Date.now() });
    const files = Object.keys(disk).map(file);
    await act(async () => lines().keepListed(new Set(Object.keys(disk))));
    await act(async () => lines().askNear(files));
    await act(async () => lines().markSeen(files.map((each) => each.path)));
  };
  const form = (path: string) => lines().state.held.get(path)?.answer.content.form;
  return { lines, read, form };
}

it("reads the lines of a file that left the list and came back, as of any other", async () => {
  const { lines, read, form } = open();
  await read();
  await waitFor(() => expect(form("a")).toBe("lines"));
  // A commit took it in.
  delete disk.a;
  forgetRead(REPO, (path) => path === "a");
  await read();
  disk.a = "two";
  await read();
  await waitFor(() => expect(form("a")).toBe("lines"));
  expect(lines().state.held.get("a")!.answer.stamp).toBe("two");
  expect(isStale(file("a"), lines().state)).toBe(false);
});

it("takes a file for changed while its lines could not be read, and asks again with the next list", async () => {
  const { lines, read, form } = open();
  git.lines.mockImplementationOnce(async (_: string, { paths }: { paths: string[] }) => paths.map((path) => ({ ...answered("gone"), path })));
  await read();
  await waitFor(() => expect(form("a")).toBe("none"));
  expect(isStale(file("a"), lines().state)).toBe(true);
  await read();
  await waitFor(() => expect(form("a")).toBe("lines"));
  expect(isStale(file("a"), lines().state)).toBe(false);
});

it("keeps the state a person read when Read again came to nothing", async () => {
  const { lines, read, form } = open();
  await read();
  await waitFor(() => expect(form("a")).toBe("lines"));
  await read();
  disk.a = "two";
  await read();
  expect(isStale(file("a"), lines().state)).toBe(true);
  git.lines.mockImplementationOnce(async (_: string, { paths }: { paths: string[] }) => paths.map((path) => ({ ...answered("gone"), path })));
  await act(async () => lines().renew("a"));
  await read();
  expect(isStale(file("a"), lines().state)).toBe(true);
  expect(isAwaited(file("a"), lines().state)).toBe(false);
});

it("does not take a file for read again by the lines that stand a moment longer after it was thrown away", async () => {
  const { lines, read, form } = open();
  await read();
  await waitFor(() => expect(form("a")).toBe("lines"));
  await read();
  forgetRead(REPO, (path) => path === "a");
  // The page draws once more before the list without the file is read.
  await act(async () => lines().markSeen(["a"]));
  delete disk.a;
  await read();
  disk.a = "two";
  await read();
  await waitFor(() => expect(form("a")).toBe("lines"));
  await read();
  expect(isStale(file("a"), lines().state)).toBe(false);
});

it("says nothing of a file that the person's own act changed, and still says it of one changed after", async () => {
  const { lines, read, form } = open();
  await read();
  await waitFor(() => expect(form("b")).toBe("lines"));
  await read();
  // A pull writes `a` and leaves `b`.
  disk.a = "pulled";
  tellFilesMoved(REPO);
  settleReadings(REPO, new Map(Object.entries(disk)));
  await read();
  await waitFor(() => expect(lines().state.held.get("a")?.answer.stamp).toBe("pulled"));
  await read();
  expect(isStale(file("a"), lines().state)).toBe(false);
  disk = { a: "by an agent", b: "by an agent" };
  await read();
  expect([isStale(file("a"), lines().state), isStale(file("b"), lines().state)]).toEqual([true, true]);
});
