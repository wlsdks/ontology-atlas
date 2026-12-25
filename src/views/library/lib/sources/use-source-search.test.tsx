import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useSourceSearch } from "./use-source-search";

const client = vi.hoisted(() => ({ searchSourceUnits: vi.fn(), closeSourceSearch: vi.fn() }));
vi.mock("@/shared/lib/library/source-text-client", () => client);

interface Landed { read: number[]; hits: unknown[] }
interface Asked {
  request: { rootPath: string; needle: string; paths: string[] };
  progress: (landed: Landed) => Promise<void>;
  reply: (hits: unknown[], capped?: boolean, unread?: number[]) => Promise<void>;
  fail: (code: string) => Promise<void>;
}

/** Every search asked for, held until the test answers it. */
let asked: Asked[] = [];
/** What was asked, in order: each search's needle and each close. */
let order: string[] = [];

const found = (file: number, text: string, matches = 1) => ({ file, matches, unit: { anchor: "l1", kind: "line", text } });
const source = (path: string, mtime = 1) => ({ path, bytes: 10, mtime });

beforeEach(() => {
  asked = [];
  order = [];
  client.searchSourceUnits.mockReset().mockImplementation((request: Asked["request"], onProgress: (landed: Landed) => void) => {
    order.push(request.needle);
    return new Promise((resolve, reject) => {
      asked.push({
        request,
        progress: (landed) => act(async () => onProgress(landed)),
        reply: (hits, capped = false, unread = []) => act(async () => resolve({ hits, capped, unread })),
        fail: (code) => act(async () => reject(code)),
      });
    });
  });
  client.closeSourceSearch.mockReset().mockImplementation(async () => { order.push("close"); });
});
afterEach(cleanup);

const open = (initial: { needle: string; sources?: ReturnType<typeof source>[]; vaultScope?: string; rootPath?: string | null; enabled?: boolean }) =>
  renderHook(
    ({ needle, sources = [source("sources/a.txt"), source("sources/b.txt")], vaultScope = "folder", rootPath = "/vault", enabled = true }: typeof initial) =>
      useSourceSearch({ sources, rootPath, vaultScope, needle, enabled }),
    { initialProps: initial },
  );

it("reads nothing until a query is typed, then asks for every planned file in one question", async () => {
  const { result, rerender } = open({ needle: "" });
  expect(result.current.phase).toBe("idle");
  expect(asked).toHaveLength(0);
  rerender({ needle: "match" });
  expect(result.current).toMatchObject({ phase: "reading", readCount: 0, plannedCount: 2 });
  expect(asked.map(({ request }) => request)).toEqual([{ rootPath: "/vault", needle: "match", paths: ["sources/a.txt", "sources/b.txt"] }]);
  await asked[0]!.reply([found(1, "a match", 3)]);
  expect(result.current).toMatchObject({ phase: "ready", readCount: 2, passageCount: 3 });
  expect([...result.current.hits.values()]).toEqual([
    { path: "sources/b.txt", anchor: "l1", label: { kind: "line", number: 1 }, text: "a match", matches: 3 },
  ]);
});

it("counts each file as it is read, and keeps what was found once the reply lands", async () => {
  const { result } = open({ needle: "match" });
  await asked[0]!.progress({ read: [1], hits: [found(1, "b match")] });
  expect(result.current).toMatchObject({ phase: "reading", readCount: 1, passageCount: 1 });
  expect([...result.current.read]).toEqual(["sources/b.txt"]);
  await asked[0]!.reply([found(0, "a match"), found(1, "b match")]);
  expect(result.current).toMatchObject({ phase: "ready", readCount: 2, passageCount: 2 });
  expect([...result.current.hits.keys()]).toEqual(["sources/a.txt", "sources/b.txt"]);
  // Progress overtaken by the reply adds nothing.
  await asked[0]!.progress({ read: [1], hits: [found(1, "b match")] });
  expect(result.current).toMatchObject({ phase: "ready", readCount: 2, passageCount: 2 });
});

it("keeps the last answer drawn until the next one lands, and ignores one that was outdated", async () => {
  const { result, rerender } = open({ needle: "ma" });
  await asked[0]!.reply([found(0, "match"), found(1, "map")]);
  rerender({ needle: "mat" });
  expect(result.current).toMatchObject({ phase: "ready", passageCount: 2 });
  rerender({ needle: "matc" });
  await asked[1]!.reply([found(1, "late")]);
  expect(result.current.passageCount).toBe(2);
  await asked[2]!.reply([found(0, "match")]);
  expect([...result.current.hits.values()].map(({ text }) => text)).toEqual(["match"]);
  // One search, however many keystrokes: it was never closed.
  expect(order).toEqual(["ma", "mat", "matc"]);
});

it("shows a file as unread from the moment its version leaves the list", async () => {
  const at = (mtime: number) => [source("sources/a.txt", mtime), source("sources/b.txt")];
  const { result, rerender } = open({ needle: "match", sources: at(1) });
  await asked[0]!.reply([found(0, "match first version"), found(1, "match unchanged")]);
  rerender({ needle: "match", sources: at(2) });
  expect(result.current).toMatchObject({ phase: "reading", readCount: 1 });
  expect([...result.current.hits.keys()]).toEqual(["sources/b.txt"]);
  await asked[1]!.reply([found(0, "match second version"), found(1, "match unchanged")]);
  expect(result.current.hits.get("sources/a.txt")?.text).toBe("match second version");
});

it("closes the search when the query is cleared, and shows nothing of it when typing resumes", async () => {
  const { result, rerender } = open({ needle: "match" });
  await asked[0]!.reply([found(0, "match")]);
  rerender({ needle: "" });
  expect(result.current.phase).toBe("idle");
  rerender({ needle: "other" });
  expect(result.current).toMatchObject({ phase: "reading", readCount: 0, passageCount: 0 });
  expect(order).toEqual(["match", "close", "other"]);
  rerender({ needle: "other", enabled: false });
  expect(result.current.phase).toBe("idle");
  expect(order).toEqual(["match", "close", "other", "close"]);
});

it("closes the search when the list goes, or another folder opens, before asking again", async () => {
  const { result, rerender, unmount } = open({ needle: "new", vaultScope: "old" });
  rerender({ needle: "new", vaultScope: "new" });
  await asked[0]!.reply([found(0, "new from old folder")]);
  expect(result.current).toMatchObject({ phase: "reading", readCount: 0 });
  await asked[1]!.reply([found(0, "new folder")]);
  expect(result.current.hits.get("sources/a.txt")?.text).toBe("new folder");
  rerender({ needle: "new", vaultScope: "new", rootPath: "/other" });
  unmount();
  expect(order).toEqual(["new", "close", "new", "close", "new", "close"]);
});

it("never asks for a Markdown source, which the vault index searches, and asks for an upper-case .MD", async () => {
  const { result } = open({ needle: "match", sources: ["sources/notes.md", "sources/README.MD", "sources/fees.csv"].map((path) => source(path)) });
  expect(asked[0]!.request.paths).toEqual(["sources/fees.csv", "sources/README.MD"]);
  expect(result.current.plannedCount).toBe(2);
});

it("counts no file as read when the folder cannot be searched, and asks again only on request", async () => {
  const { result } = open({ needle: "match" });
  await asked[0]!.fail("vault-root-not-granted");
  expect(result.current).toMatchObject({ phase: "refused", readCount: 0, passageCount: 0, capped: false });
  expect(asked).toHaveLength(1);
  act(() => result.current.askAgain());
  expect(result.current.phase).toBe("reading");
  expect(asked).toHaveLength(2);
});

it("reads nothing without an opened folder, and is done at once", () => {
  const { result } = open({ needle: "match", rootPath: null });
  expect(result.current).toMatchObject({ phase: "ready", readCount: 2, passageCount: 0 });
  expect(order).toEqual([]);
});

it("is done at once when no source is left to read", () => {
  const { result } = open({ needle: "match", sources: [source("sources/notes.md")] });
  expect(result.current).toMatchObject({ phase: "ready", plannedCount: 0 });
  expect(asked).toHaveLength(0);
});

it("says the search was capped when the files had grown since they were listed", async () => {
  const { result } = open({ needle: "match" });
  expect(result.current.capped).toBe(false);
  await asked[0]!.reply([], true);
  expect(result.current).toMatchObject({ phase: "ready", capped: true });
  // Progress overtaken by the reply does not take the notice away.
  await asked[0]!.progress({ read: [0], hits: [] });
  expect(result.current).toMatchObject({ phase: "ready", capped: true });
});

/** Recorded from the hook when it still matched here; `src-tauri/crates/vault-screens/src/source_search_tests.rs` holds the matcher to it. */
it("plans, counts and captions the recorded queries as it did when it matched the text itself", async () => {
  const golden = JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/source-search-golden.json"), "utf8")) as {
    files: Array<{ path: string; bytes?: number; base64?: string }>;
    read: string[];
    capped: boolean;
    queries: Array<{ needle: string; passageCount: number; hits: Array<{ path: string; anchor: string; label: { kind: string; title?: string; sheet?: string }; text: string; matches: number }> }>;
  };
  const sources = golden.files.map(({ path, bytes, base64 }) => ({ path, mtime: 1, bytes: bytes ?? Buffer.from(base64!, "base64").length }));
  const { result, rerender } = open({ needle: "", sources });
  for (const [at, query] of golden.queries.entries()) {
    rerender({ needle: query.needle, sources });
    const { needle, paths } = asked.at(-1)!.request;
    expect(needle).toBe(query.needle);
    expect(paths.toSorted()).toEqual(golden.read);
    // The answer as the app gives it, in the order asked.
    const hits = paths.flatMap((path, file) => {
      const hit = query.hits.find((one) => one.path === path);
      if (!hit) return [];
      const kind = { line: "line", record: "row", "sheet-row": "row", heading: "heading" }[hit.label.kind] ?? "paragraph";
      return [{ file, matches: hit.matches, unit: { anchor: hit.anchor, kind, text: hit.text, sheet: hit.label.sheet, heading: hit.label.title } }];
    });
    await asked.at(-1)!.reply(hits);
    expect(result.current, `query ${at}: ${query.needle}`).toMatchObject({ phase: "ready", capped: golden.capped, passageCount: query.passageCount });
    expect([...result.current.hits.values()]).toEqual(query.hits);
  }
});
