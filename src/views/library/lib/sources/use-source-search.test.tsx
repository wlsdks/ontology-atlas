import { act, cleanup, renderHook } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useSourceSearch } from "./use-source-search";

const client = vi.hoisted(() => ({ readSourceUnits: vi.fn() }));
vi.mock("@/shared/lib/library/source-text-client", () => client);

const unitsOf = (text: string) => ({ units: [{ anchor: "l1", kind: "line", text }] });
const readsOf = (path: string) => client.readSourceUnits.mock.calls.filter(([, read]) => read === path).length;

beforeEach(() => { client.readSourceUnits.mockReset(); });
afterEach(cleanup);

it("rereads a retired file version while keeping unchanged files cached", async () => {
  let text = "# match first version";
  client.readSourceUnits.mockImplementation(async (_root: string, path: string) => unitsOf(path === "sources/a.txt" ? text : "# match unchanged"));
  const { result, rerender } = renderHook(({ mtime, needle }) => useSourceSearch({
    sources: [{ path: "sources/a.txt", bytes: 100, mtime }, { path: "sources/b.txt", bytes: 100, mtime: 1 }],
    rootPath: "/vault", vaultScope: "versions", needle, enabled: true,
  }), { initialProps: { mtime: 1, needle: "match" } });
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  text = "# match second version";
  rerender({ mtime: 2, needle: "match" });
  await waitFor(() => expect(result.current.hits.get("sources/a.txt")?.text).toBe(text));
  text = "# match returned version with new bytes";
  rerender({ mtime: 1, needle: "match" });
  await waitFor(() => expect(result.current.hits.get("sources/a.txt")?.text).toBe(text));
  expect(readsOf("sources/a.txt")).toBe(3);
  expect(readsOf("sources/b.txt")).toBe(1);
  rerender({ mtime: 1, needle: "returned" });
  await waitFor(() => expect(result.current.hits.size).toBe(1));
  expect(readsOf("sources/a.txt")).toBe(3);
});

it("retires removed files while idle without reading until a query resumes", async () => {
  let text = "# match before removal";
  client.readSourceUnits.mockImplementation(async () => unitsOf(text));
  const { result, rerender } = renderHook(({ present, needle, enabled }) => useSourceSearch({
    sources: present ? [{ path: "sources/a.txt", bytes: 100, mtime: 1 }] : [],
    rootPath: "/vault", vaultScope: "removed", needle, enabled,
  }), { initialProps: { present: true, needle: "match", enabled: true } });
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  rerender({ present: false, needle: "", enabled: true });
  text = "# match after return";
  rerender({ present: true, needle: "", enabled: true });
  expect(result.current.phase).toBe("idle");
  expect(client.readSourceUnits).toHaveBeenCalledTimes(1);
  rerender({ present: true, needle: "match", enabled: false });
  expect(client.readSourceUnits).toHaveBeenCalledTimes(1);
  rerender({ present: true, needle: "match", enabled: true });
  await waitFor(() => expect(result.current.hits.get("sources/a.txt")?.text).toBe(text));
  expect(client.readSourceUnits).toHaveBeenCalledTimes(2);
});

it("does not reread an in-flight file when the preceding result is published", async () => {
  const landed = new Map<string, () => void>();
  client.readSourceUnits.mockImplementation((_root: string, path: string) => new Promise((resolve) => {
    landed.set(path, () => resolve(unitsOf("# match")));
  }));
  const paths = ["sources/a.txt", "sources/b.txt"];
  const sources = paths.map(path => ({ path, bytes: 10, mtime: 1 }));
  const { result } = renderHook(() => useSourceSearch({
    sources, rootPath: "/vault", vaultScope: "single-reader", needle: "match", enabled: true,
  }));
  await waitFor(() => expect(landed.size).toBe(2));
  await act(async () => landed.get(paths[1])!());
  expect(result.current).toMatchObject({ phase: "reading", readCount: 1 });
  await act(async () => landed.get(paths[0])!());
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  expect(client.readSourceUnits).toHaveBeenCalledTimes(2);
  expect(result.current.readCount).toBe(2);
  expect(result.current.hits.size).toBe(2);
});

it("discards an old folder read after the search scope changes", async () => {
  const releases: Array<(units: unknown) => void> = [];
  client.readSourceUnits.mockImplementation(() => new Promise((resolve) => releases.push(resolve)));
  const sources = [{ path: "sources/a.txt", bytes: 10, mtime: 1 }];
  const { result, rerender } = renderHook(({ scope }) => useSourceSearch({
    sources, rootPath: "/vault", vaultScope: scope, needle: "new", enabled: true,
  }), { initialProps: { scope: "old" } });
  await waitFor(() => expect(releases).toHaveLength(1));
  rerender({ scope: "new" });
  await waitFor(() => expect(releases).toHaveLength(2));
  await act(async () => releases[0](unitsOf("# new from old folder")));
  expect(result.current.readCount).toBe(0);
  expect(result.current.hits.size).toBe(0);
  await act(async () => releases[1](unitsOf("# new folder")));
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  expect(result.current.hits.get(sources[0].path)?.text).toBe("# new folder");
});

it("never opens a Markdown source, which the vault index searches", async () => {
  client.readSourceUnits.mockImplementation(async () => unitsOf("match"));
  const { result } = renderHook(() => useSourceSearch({
    sources: ["sources/notes.md", "sources/fees.csv"].map((path) => ({ path, bytes: 10, mtime: 1 })),
    rootPath: "/vault", vaultScope: "markdown", needle: "match", enabled: true,
  }));
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  expect(client.readSourceUnits.mock.calls).toEqual([["/vault", "sources/fees.csv"]]);
  expect([...result.current.hits.keys()]).toEqual(["sources/fees.csv"]);
  expect(result.current.plannedCount).toBe(1);
});

it("searches an upper-case .MD source, which the vault index does not admit", async () => {
  client.readSourceUnits.mockImplementation(async () => unitsOf("match"));
  const { result } = renderHook(() => useSourceSearch({
    sources: [{ path: "sources/README.MD", bytes: 10, mtime: 1 }],
    rootPath: "/vault", vaultScope: "markdown", needle: "match", enabled: true,
  }));
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  expect([...result.current.hits.keys()]).toEqual(["sources/README.MD"]);
});

it("counts a file that cannot be read as read, and asks for it once however often the query changes", async () => {
  client.readSourceUnits.mockRejectedValue("source-damaged: no central directory");
  const { result, rerender } = renderHook(({ needle }) => useSourceSearch({
    sources: [{ path: "sources/a.docx", bytes: 10, mtime: 1 }], rootPath: "/vault", vaultScope: "damaged", needle, enabled: true,
  }), { initialProps: { needle: "match" } });
  await waitFor(() => expect(result.current).toMatchObject({ phase: "ready", readCount: 1 }));
  rerender({ needle: "matches" });
  expect(result.current.phase).toBe("ready");
  expect(client.readSourceUnits).toHaveBeenCalledTimes(1);
});

it("asks for no more files once the query is cleared", async () => {
  const land: Array<() => void> = [];
  client.readSourceUnits.mockImplementation(() => new Promise((resolve) => land.push(() => resolve(unitsOf("match")))));
  const sources = Array.from({ length: 12 }, (_, index) => ({ path: `sources/${index}.txt`, bytes: 10, mtime: 1 }));
  const { rerender } = renderHook(({ needle }) => useSourceSearch({ sources, rootPath: "/vault", vaultScope: "cleared", needle, enabled: true }),
    { initialProps: { needle: "match" } });
  await waitFor(() => expect(land).toHaveLength(4));
  rerender({ needle: "" });
  await act(async () => { for (const reply of [...land]) reply(); });
  expect(client.readSourceUnits).toHaveBeenCalledTimes(4);
});
