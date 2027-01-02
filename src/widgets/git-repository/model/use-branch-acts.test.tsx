import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { IntlProvider } from "use-intl";
import { beforeEach, expect, it, vi } from "vitest";

import type { GitStatusResult } from "@/shared/lib/git/tauri-git";
import type { AgentHere } from "@/shared/lib/git/use-agents-here";

import en from "../../../../messages/en.json";
import { useBranchActs } from "./use-branch-acts";
import { refreshChangedFileCount } from "./use-changed-file-count";

const order = vi.hoisted((): string[] => []);
const git = vi.hoisted(() => ({ count: vi.fn(), changes: vi.fn() }));
vi.mock("@/shared/lib/git/tauri-git", async (original) => ({ ...(await original<object>()), gitChangedFileCount: git.count }));
vi.mock("@/shared/lib/git/repository/changes", async (original) => ({ ...(await original<object>()), gitRepositoryChanges: git.changes }));
vi.mock("@/shared/lib/git/repository/branch-acts", async (original) => ({
  ...(await original<object>()),
  prepareSwitch: () => {
    order.push("look");
    return async () => {
      order.push("press");
      return { kind: "switched", branch: "feat/other", stash: null, isHookLeftOut: false, leftCommit: null, notWritten: [] };
    };
  },
}));

const status = { initialized: true, repoRoot: "/repo", branch: "main", detached: false, headHash: "a".repeat(40), operation: null } as unknown as GitStatusResult;
const goal = { kind: "switch", to: { kind: "local", branch: "feat/other" } } as const;
const row = { path: "src/a.ts", added: 1, removed: 0 };
let folder = "";
let made = 0;

/** Presses Switch where the page last counted `known` files, and `found` are there by then. */
async function pressSwitch(known: number | null, found: object[], here: AgentHere[] = []) {
  git.count.mockResolvedValue(known);
  await refreshChangedFileCount(folder);
  let answer = () => {};
  git.changes.mockImplementation(() => {
    order.push("files");
    return new Promise((resolve) => (answer = () => resolve({ rows: found, total: found.length })));
  });
  const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale="en" messages={en}>{children}</IntlProvider>;
  const { result } = renderHook(() => useBranchActs({ vaultPath: folder, status, here, isBusy: false, refresh: async () => order.push("read again"), isOnScreen: () => true, onOpen: () => {}, onRenamed: () => {}, onRefused: () => {}, onBegin: () => {}, failureLookup: () => undefined }), { wrapper });
  await act(async () => void result.current.want(goal));
  order.push("files answer");
  await act(async () => answer());
  return result;
}

beforeEach(() => {
  order.length = 0;
  folder = `/repo-${(made += 1)}`;
});

it("looks at the switch beside the files, and presses it only once they are known to be none", async () => {
  const result = await pressSwitch(0, []);
  expect(order).toEqual(["look", "files", "files answer", "press", "read again"]);
  expect(result.current.said).toMatchObject({ kind: "switched", branch: "feat/other" });
});

it("asks about a file that came since the last count, and leaves what was looked at", async () => {
  const result = await pressSwitch(0, [row]);
  expect(order).toEqual(["look", "files", "files answer"]);
  expect(result.current.asked).toMatchObject({ total: 1, files: [row] });
  git.changes.mockResolvedValue({ rows: [row], total: 1 });
  await act(() => result.current.go("bring"));
  // The answer is given a look of its own, at the files as they are by then.
  expect(order).toEqual(["look", "files", "files answer", "look", "press", "read again"]);
});

it.each<[string, number | null, AgentHere[]]>([
  ["files are known", 2, []],
  ["nothing is counted yet", null, []],
  ["an agent has the folder open", 0, [{ state: "open", worktreeId: "main" } as unknown as AgentHere]],
])("looks at no switch before the question where %s", async (_, known, here) => {
  const result = await pressSwitch(known, [row], here);
  expect(order).toEqual(["files", "files answer"]);
  expect(result.current.asked).not.toBeNull();
});

it("counts the files that came along as they are after the switch", async () => {
  const result = await pressSwitch(2, [row, { ...row, path: "src/alike.ts" }]);
  expect(result.current.asked).toMatchObject({ total: 2 });
  // The other branch has one of them alike, so only the other is uncommitted there.
  git.changes.mockResolvedValue({ rows: [row], total: 1 });
  await act(() => result.current.go("bring"));
  expect(result.current.said).toMatchObject({ kind: "switched", files: 1 });
});

it("says the switch happened though the files could not be counted after it", async () => {
  const result = await pressSwitch(1, [row]);
  git.changes.mockRejectedValue(new Error("git-timed-out: git status"));
  await act(() => result.current.go("bring"));
  expect(result.current.said).toMatchObject({ kind: "switched", files: 1 });
});
