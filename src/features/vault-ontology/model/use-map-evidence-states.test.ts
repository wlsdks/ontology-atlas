import { act, renderHook } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { createFakeGitDates, pathsAskedToDate, type FakeGitDates } from "@/tests/helpers/fake-git-dates";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { resetSharedEvidenceWalk, useMapEvidenceStates } from "./use-map-evidence-states";

const git = vi.hoisted(() => ({
  since: vi.fn(),
  texts: vi.fn(),
  root: "/vault",
  docs: [] as { slug: string; frontmatter: Record<string, unknown> }[],
  vault: null as unknown,
  builds: 0,
}));

const DOCS = [
  { slug: "capabilities/pay", frontmatter: { kind: "capability", path: "src/pay.ts" } },
  { slug: "capabilities/ship", frontmatter: { kind: "capability", path: "src/ship.ts" } },
  { slug: "capabilities/list", frontmatter: { kind: "capability", path: "src/list.ts" } },
];

vi.mock("@/entities/vault-session", () => ({
  useDataSourceMode: () => "local",
  useLocalVault: () => git.vault,
  useLocalVaultState: () => git.vault,
  useLocalVaultActions: () => git.vault,
}));
vi.mock("@/shared/lib/vault-folder/select-open-vault-handle", () => ({
  selectOpenVaultHandle: (_status: string, handle: unknown) => handle,
}));
vi.mock("@/shared/lib/vault-folder/native-vault/tauri-vault-runtime", () => ({
  getTauriVaultRootPath: () => git.root,
}));
vi.mock("@/shared/lib/git/evidence-states", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/git/evidence-states")>();
  return {
    ...actual,
    buildEvidenceConcepts: (...args: Parameters<typeof actual.buildEvidenceConcepts>) => {
      git.builds += 1;
      return actual.buildEvidenceConcepts(...args);
    },
  };
});
vi.mock("@/shared/lib/git/tauri-git", () => ({
  gitDatesSince: git.since,
  gitEvidenceTextPairs: git.texts,
}));

const node = (slug: string): KnowledgeGraphNode => ({
  id: `capability:${slug}`,
  title: slug,
  kind: "capability",
  projectIds: ["shop"],
  evidenceIds: [`capabilities/${slug}`],
  lastApprovedAt: new Date(0),
  lastApprovedBy: "test",
});
const NODES = [node("pay"), node("ship"), node("list")];
const DOC_TIME = "2026-11-01T00:00:00Z";
const CODE_TIME = "2026-11-10T00:00:00Z";
const WALK = [
  { path: "capabilities/pay.md", exists: true, isDir: false, lastChangedAt: DOC_TIME },
  { path: "capabilities/ship.md", exists: true, isDir: false, lastChangedAt: DOC_TIME },
  { path: "capabilities/list.md", exists: true, isDir: false, lastChangedAt: CODE_TIME },
  { path: "src/pay.ts", exists: true, isDir: false, lastChangedAt: CODE_TIME },
  { path: "src/ship.ts", exists: false, isDir: false, lastChangedAt: null },
  { path: "src/list.ts", exists: true, isDir: false, lastChangedAt: DOC_TIME },
];

type Change = (typeof WALK)[number] & { lastCommit?: string };
let repository: FakeGitDates;
/** What the history and the working tree answer from now on, under a history of its own name. */
function commit(changes: readonly Change[]): void {
  repository.history = `h${Number(repository.history?.slice(1) ?? 0) + 1}`;
  repository.documents = new Map(changes.filter((change) => change.path.endsWith(".md")).map((change) => [change.path, change]));
  repository.code = new Map(changes.filter((change) => !change.path.endsWith(".md")).map((change) => [change.path, change]));
}

beforeEach(() => {
  resetSharedEvidenceWalk();
  git.root = "/vault";
  git.builds = 0;
  git.docs = DOCS;
  git.vault = { status: "ready", handle: { name: "vault" }, manifest: { get docs() { return git.docs; } }, lastLoadedAt: 1 };
  repository = createFakeGitDates();
  commit(WALK);
  git.since.mockReset();
  git.since.mockImplementation(repository.since);
  git.texts.mockReset();
  git.texts.mockResolvedValue([]);
});

describe("useMapEvidenceStates", () => {
  const PAY_COMMIT = "b".repeat(40);
  const COMMITTED_WALK = WALK.map((row) => (row.path === "capabilities/pay.md" ? { ...row, lastCommit: PAY_COMMIT } : row));

  it("keeps a capability current when its moved file changed only in comments since its document", async () => {
    commit(COMMITTED_WALK);
    git.texts.mockResolvedValue([
      { path: "src/pay.ts", commit: PAY_COMMIT, before: "// old\nexport const pay = 1;\n", after: "// new\nexport const pay = 1;\n" },
    ]);
    const map = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    await waitFor(() => expect(map.result.current.availability).toBe("measured"));
    expect(git.texts).toHaveBeenCalledWith("/vault", [{ commit: PAY_COMMIT, path: "src/pay.ts" }]);
    expect(map.result.current.states.get("capability:pay")).toBe("current");
  });

  it("keeps it stale when the code changed or the old file could not be read", async () => {
    commit(COMMITTED_WALK);
    git.texts
      .mockResolvedValueOnce([{ path: "src/pay.ts", commit: PAY_COMMIT, before: "export const pay = 1;\n", after: "export const pay = 2;\n" }])
      .mockRejectedValueOnce(new Error("git-not-runnable"));
    const first = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    await waitFor(() => expect(first.result.current.availability).toBe("measured"));
    expect(first.result.current.states.get("capability:pay")).toBe("stale");
    first.unmount();
    resetSharedEvidenceWalk();
    const second = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    await waitFor(() => expect(second.result.current.availability).toBe("measured"));
    expect(second.result.current.states.get("capability:pay")).toBe("stale");
  });

  it("reads every moved pair in chunks, the last one included, and keeps a capability current only when all are unchanged", async () => {
    const files = Array.from({ length: 300 }, (_, index) => `many/f${String(index).padStart(3, "0")}.ts`);
    const elements = files.map((path, index) => ({ slug: `elements/e${index}`, frontmatter: { kind: "element", path } }));
    git.docs = [
      { slug: "capabilities/many", frontmatter: { kind: "capability", elements: elements.map((element) => element.slug) } },
      ...elements,
    ];
    commit([
      { path: "capabilities/many.md", exists: true, isDir: false, lastChangedAt: DOC_TIME, lastCommit: PAY_COMMIT },
      ...files.map((path) => ({ path, exists: true, isDir: false, lastChangedAt: CODE_TIME })),
    ]);
    const echo = (changedPath: string | null) => async (_root: string, pairs: { commit: string; path: string }[]) =>
      pairs.map((pair) => ({ ...pair, before: "export const v = 1;\n", after: pair.path === changedPath ? "export const v = 2;\n" : "// why\nexport const v = 1;\n" }));
    git.texts.mockImplementation(echo(null));
    const many = renderHook(() => useMapEvidenceStates({ nodes: [node("many")], enabled: true }));
    await waitFor(() => expect(many.result.current.availability).toBe("measured"));
    expect(git.texts.mock.calls.map((call) => call[1].length)).toEqual([256, 44]);
    expect(many.result.current.states.get("capability:many")).toBe("current");
    many.unmount();

    resetSharedEvidenceWalk();
    git.texts.mockReset();
    git.texts.mockImplementation(echo(files.at(-1)!));
    const changed = renderHook(() => useMapEvidenceStates({ nodes: [node("many")], enabled: true }));
    await waitFor(() => expect(changed.result.current.availability).toBe("measured"));
    expect(changed.result.current.states.get("capability:many")).toBe("stale");
  });

  it("reads a moved file's text again only when the file is written", async () => {
    commit(COMMITTED_WALK);
    const reading = (after: string) => [{ path: "src/pay.ts", commit: PAY_COMMIT, before: "export const pay = 1;\n", after }];
    git.texts.mockResolvedValue(reading("// a\nexport const pay = 1;\n"));
    const map = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    await waitFor(() => expect(map.result.current.states.get("capability:pay")).toBe("current"));
    const save = async (loadedAt: number) => {
      const asks = repository.asks.length;
      git.vault = { ...(git.vault as object), lastLoadedAt: loadedAt };
      map.rerender();
      await waitFor(() => expect(repository.asks.length).toBeGreaterThan(asks));
      await act(async () => {});
    };

    await save(2);
    expect(git.texts).toHaveBeenCalledTimes(1);

    // Written a moment ago: an equal stamp would prove nothing yet, so every save compares it.
    repository.stamps.set("src/pay.ts", null);
    await save(3);
    await waitFor(() => expect(git.texts).toHaveBeenCalledTimes(2));
    await save(4);
    await waitFor(() => expect(git.texts).toHaveBeenCalledTimes(3));

    repository.stamps.set("src/pay.ts", "v2");
    git.texts.mockResolvedValue(reading("export const pay = 2;\n"));
    await save(5);
    await waitFor(() => expect(map.result.current.states.get("capability:pay")).toBe("stale"));
    await save(6);
    expect(git.texts).toHaveBeenCalledTimes(4);
    expect(pathsAskedToDate(repository)).toHaveLength(WALK.length);
  });

  it("reads a verdict again after history moved, since what a commit holds may read differently", async () => {
    commit(COMMITTED_WALK);
    git.texts.mockResolvedValue([{ path: "src/pay.ts", commit: PAY_COMMIT, before: "export const pay = 1;\n", after: "// a\nexport const pay = 1;\n" }]);
    const map = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    await waitFor(() => expect(map.result.current.states.get("capability:pay")).toBe("current"));
    commit(COMMITTED_WALK);
    git.texts.mockResolvedValue([{ path: "src/pay.ts", commit: PAY_COMMIT, before: "export const pay = 2;\n", after: "// a\nexport const pay = 1;\n" }]);
    act(() => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(map.result.current.states.get("capability:pay")).toBe("stale"));
  });

  it("asks Git to date nothing after a save and keeps the evidence object while its answer is equal", async () => {
    const map = renderHook(() => useMapEvidenceStates({ nodes: NODES.map((each) => ({ ...each })), enabled: true }));
    await waitFor(() => expect(map.result.current.availability).toBe("measured"));
    const first = map.result.current;
    for (const loadedAt of [2, 3, 4]) {
      repository.asks.length = 0;
      git.docs = DOCS.map((each) => ({ ...each }));
      git.vault = { ...(git.vault as object), lastLoadedAt: loadedAt };
      map.rerender();
      await waitFor(() => expect(repository.asks).toHaveLength(1));
      await act(async () => {});
      expect(pathsAskedToDate(repository)).toEqual([]);
      expect(map.result.current).toBe(first);
    }
    // A commit that touched none of these files reads everything again and changes nothing shown.
    commit(WALK);
    act(() => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(pathsAskedToDate(repository)).toHaveLength(WALK.length));
    await act(async () => {});
    expect(map.result.current).toBe(first);
  });

  it("shows a cited file deleted on disk although history did not move", async () => {
    const map = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    await waitFor(() => expect(map.result.current.states.get("capability:list")).toBe("current"));
    repository.code.set("src/list.ts", { path: "src/list.ts", exists: false, isDir: false, lastChangedAt: DOC_TIME });
    repository.stamps.set("src/list.ts", "gone");
    repository.asks.length = 0;
    git.vault = { ...(git.vault as object), lastLoadedAt: 2 };
    map.rerender();
    await waitFor(() => expect(map.result.current.stalePaths.get("capability:list")?.gone).toBe(true));
    expect(pathsAskedToDate(repository)).toEqual([]);
  });

  it("follows a commit, a checkout back and a code edit made outside Atlas while no vault file changes", async () => {
    const seen = async (state: string) => {
      act(() => void window.dispatchEvent(new Event("focus")));
      await waitFor(() => expect(map.result.current.states.get("capability:list")).toBe(state));
    };
    const map = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    await waitFor(() => expect(map.result.current.states.get("capability:list")).toBe("current"));

    commit(WALK.map((row) => (row.path === "src/list.ts" ? { ...row, lastChangedAt: "2026-11-20T00:00:00Z" } : row)));
    await seen("stale");
    commit(WALK);
    await seen("current");

    // The code is newer than its document, and only its comments differ until someone edits it.
    const code = { ...WALK[5]!, lastChangedAt: "2026-11-20T00:00:00Z" };
    const text = (after: string) => [{ path: "src/list.ts", commit: PAY_COMMIT, before: "export const list = 1;\n", after }];
    git.texts.mockResolvedValue(text("// why\nexport const list = 1;\n"));
    commit([{ ...WALK[2]!, lastCommit: PAY_COMMIT }, code, ...WALK.filter((_, at) => at !== 2 && at !== 5)]);
    act(() => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(git.texts).toHaveBeenCalledTimes(1));
    await seen("current");

    repository.stamps.set("src/list.ts", "v2");
    git.texts.mockResolvedValue(text("export const list = 2;\n"));
    await seen("stale");
  });

  it("asks once more after a walk for the saves made while it ran", async () => {
    const held: (() => void)[] = [];
    git.since.mockImplementation((root, ask) => new Promise((resolve) => held.push(() => resolve(repository.since(root, ask)))));
    const map = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    await waitFor(() => expect(held).toHaveLength(1));
    for (const loadedAt of [2, 3, 4]) {
      git.vault = { ...(git.vault as object), lastLoadedAt: loadedAt };
      map.rerender();
    }
    await act(async () => held[0]!());
    await waitFor(() => expect(held).toHaveLength(2));
    // The last of those saves came with a commit, which the running walk could not know.
    commit(WALK.map((row) => (row.path === "src/list.ts" ? { ...row, lastChangedAt: "2026-11-20T00:00:00Z" } : row)));
    git.since.mockImplementation(repository.since);
    await act(async () => held[1]!());
    await waitFor(() => expect(map.result.current.states.get("capability:list")).toBe("stale"));
  });

  it("never shows dates read while history kept moving", async () => {
    const map = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    await waitFor(() => expect(map.result.current.states.get("capability:list")).toBe("current"));
    const shown = map.result.current;
    git.since.mockResolvedValue({ history: null, reset: true, rows: [] });
    git.since.mockClear();
    git.vault = { ...(git.vault as object), lastLoadedAt: 2 };
    map.rerender();
    await waitFor(() => expect(git.since.mock.calls.length).toBeGreaterThan(1));
    await act(async () => {});
    const given = git.since.mock.calls.length;
    await act(async () => {});
    expect(git.since.mock.calls.length, "it gives up until the next ask").toBe(given);
    expect(map.result.current).toBe(shown);
  });

  it("drops the states of a folder that is in no repository any more", async () => {
    const map = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    await waitFor(() => expect(map.result.current.availability).toBe("measured"));
    git.since.mockRejectedValue("git-repo-missing: ");
    git.vault = { ...(git.vault as object), lastLoadedAt: 2 };
    map.rerender();
    await waitFor(() => expect(map.result.current.availability).toBe("unreadable"));
  });

  it("walks Git once for two screens reading the same folder load, and both read the same states", async () => {
    const map = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    const page = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    await waitFor(() => expect(map.result.current.availability).toBe("measured"));
    await waitFor(() => expect(page.result.current.availability).toBe("measured"));
    expect(repository.asks).toHaveLength(1);
    expect([...page.result.current.states]).toEqual([...map.result.current.states]);
  });

  it("answers a later screen with the last answer at once, then with a walk that sees a newer commit", async () => {
    const committed = WALK.map((row) => (row.path === "src/list.ts" ? { ...row, lastChangedAt: "2026-11-20T00:00:00Z" } : row));
    const map = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    await waitFor(() => expect(map.result.current.availability).toBe("measured"));
    map.unmount();
    commit(committed);
    const page = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    expect(page.result.current.availability).toBe("measured");
    expect(page.result.current.states.get("capability:list")).toBe("current");
    await waitFor(() => expect(page.result.current.states.get("capability:list")).toBe("stale"));
  });

  it("never keeps a failed walk: the next screen walks again and measures", async () => {
    git.since.mockRejectedValueOnce(new Error("transient"));
    const map = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    await waitFor(() => expect(map.result.current.availability).toBe("unreadable"));
    map.unmount();
    const page = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    expect(page.result.current.availability).toBe("reading");
    await waitFor(() => expect(page.result.current.availability).toBe("measured"));
  });

  it("never shows one folder's answer for another, even when the first walk ends after the switch", async () => {
    let finishFirst: () => void = () => {};
    const otherFolder = WALK.map((row) => (row.path === "src/list.ts" ? { ...row, lastChangedAt: "2026-11-20T00:00:00Z" } : row));
    const firstRows = await repository.since("/vault", { history: null, vaultPaths: WALK.slice(0, 3).map((row) => row.path), repoPaths: WALK.slice(3).map((row) => row.path), seenRepoPaths: [] });
    git.since.mockImplementationOnce(() => new Promise((resolve) => (finishFirst = () => resolve(firstRows))));
    const screen = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    await waitFor(() => expect(git.since).toHaveBeenCalledTimes(1));
    commit(otherFolder);
    git.root = "/other";
    screen.rerender();
    await waitFor(() => expect(screen.result.current.states.get("capability:list")).toBe("stale"));
    await act(async () => finishFirst());
    expect(screen.result.current.states.get("capability:list")).toBe("stale");
    expect(git.since.mock.calls.map((call) => call[0])).toEqual(["/vault", "/other"]);
  });

  it("names the file a stale capability stands on, gone or moved with its date, and when its document last changed", async () => {
    const { result } = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    await waitFor(() => expect(result.current.availability).toBe("measured"));
    expect(result.current.states.get("capability:list")).toBe("current");
    expect(result.current.stalePaths.get("capability:pay")).toEqual({ path: "src/pay.ts", gone: false, changedAt: CODE_TIME, documentChangedAt: DOC_TIME, commit: null });
    expect(result.current.stalePaths.get("capability:ship")).toEqual({ path: "src/ship.ts", gone: true, changedAt: null, documentChangedAt: DOC_TIME, commit: null });
    expect(result.current.stalePaths.has("capability:list")).toBe(false);
  });

  it("names the moved file when a capability has both a moved and a gone one, as the map does", async () => {
    git.docs = [
      { slug: "capabilities/pay", frontmatter: { kind: "capability", path: "src/pay.ts", elements: ["elements/old-ledger"] } },
      { slug: "elements/old-ledger", frontmatter: { kind: "element", path: "src/gone.ts" } },
    ];
    commit([
      { path: "capabilities/pay.md", exists: true, isDir: false, lastChangedAt: DOC_TIME },
      { path: "src/gone.ts", exists: false, isDir: false, lastChangedAt: null },
      { path: "src/pay.ts", exists: true, isDir: false, lastChangedAt: CODE_TIME },
    ]);
    const { result } = renderHook(() => useMapEvidenceStates({ nodes: [node("pay")], enabled: true }));
    await waitFor(() => expect(result.current.availability).toBe("measured"));
    expect(result.current.stalePaths.get("capability:pay")).toEqual({ path: "src/pay.ts", gone: false, changedAt: CODE_TIME, documentChangedAt: DOC_TIME, commit: null });
    expect(result.current.movedPaths.get("capability:pay")).toBe("src/pay.ts");
  });

  it("names the cited file that moved last, with the commit that moved it, as the concept's cause", async () => {
    git.docs = [
      { slug: "capabilities/pay", frontmatter: { kind: "capability", path: "src/pay.ts", elements: ["elements/ledger"] } },
      { slug: "elements/ledger", frontmatter: { kind: "element", path: "src/ledger.ts" } },
    ];
    const LATER = "2026-12-01T00:00:00Z";
    commit([
      { path: "capabilities/pay.md", exists: true, isDir: false, lastChangedAt: DOC_TIME },
      { path: "src/ledger.ts", exists: true, isDir: false, lastChangedAt: LATER, lastCommit: "b".repeat(40) },
      { path: "src/pay.ts", exists: true, isDir: false, lastChangedAt: CODE_TIME, lastCommit: "a".repeat(40) },
    ]);
    const { result } = renderHook(() => useMapEvidenceStates({ nodes: [node("pay")], enabled: true }));
    await waitFor(() => expect(result.current.availability).toBe("measured"));
    expect(result.current.stalePaths.get("capability:pay")).toEqual({ path: "src/ledger.ts", gone: false, changedAt: LATER, documentChangedAt: DOC_TIME, commit: "b".repeat(40) });
  });

  it("builds the concepts once for repeated renders, and not at all without a folder or for a view that draws no evidence", async () => {
    const page = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    await waitFor(() => expect(page.result.current.availability).toBe("measured"));
    page.rerender();
    page.rerender();
    expect(git.builds).toBe(1);
    page.unmount();

    git.builds = 0;
    const hidden = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: false }));
    hidden.rerender();
    expect(git.builds).toBe(0);
    hidden.unmount();

    git.vault = { ...(git.vault as object), handle: null };
    const noFolder = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    noFolder.rerender();
    expect(git.builds).toBe(0);
    expect(git.since).toHaveBeenCalledTimes(1);
  });

  it("reads as app-only and never walks while no folder is loaded", () => {
    git.vault = { ...(git.vault as object), handle: null };
    const { result } = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    expect(result.current.availability).toBe("app-only");
    expect(result.current.stalePaths.size).toBe(0);
    expect(git.since).not.toHaveBeenCalled();
  });

  it("reads as unreadable when the walk fails", async () => {
    git.since.mockRejectedValue(new Error("no repository"));
    const { result } = renderHook(() => useMapEvidenceStates({ nodes: NODES, enabled: true }));
    await waitFor(() => expect(result.current.availability).toBe("unreadable"));
  });
});
