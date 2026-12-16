import { afterEach, describe, expect, it, vi } from "vitest";

const bridge = vi.hoisted(() => ({
  calls: [] as string[],
  gitHistory: vi.fn(),
  gitStatus: vi.fn(),
  gitDiff: vi.fn(),
}));

vi.mock("@/shared/lib/git/tauri-git", () => ({
  gitHistory: (...args: unknown[]) => {
    bridge.calls.push("git_history");
    return bridge.gitHistory(...args);
  },
  gitStatus: (...args: unknown[]) => {
    bridge.calls.push("git_status");
    return bridge.gitStatus(...args);
  },
  gitDiff: (...args: unknown[]) => {
    bridge.calls.push("git_diff");
    return bridge.gitDiff(...args);
  },
}));

import { readGitWorkspace } from "./git-workspace-read";

const STATUS = { initialized: true, ahead: 1, aheadHashes: ["a".repeat(40)] };
const STEP = { hash: "a".repeat(40), isoTime: "2026-12-09T00:00:00.000Z", files: [] };

afterEach(() => {
  bridge.calls = [];
  bridge.gitHistory.mockReset();
  bridge.gitStatus.mockReset();
  bridge.gitDiff.mockReset();
});

describe("readGitWorkspace", () => {
  it("reads the history before the status, so no listed commit is newer than the ids", async () => {
    let finishHistory: (rows: unknown[]) => void = () => undefined;
    bridge.gitHistory.mockReturnValue(new Promise((resolve) => (finishHistory = resolve)));
    bridge.gitStatus.mockResolvedValue(STATUS);
    bridge.gitDiff.mockResolvedValue({ count: 0, files: [], diff: "", tooLarge: false });

    const read = readGitWorkspace("/repo/vault", 10);
    await Promise.resolve();
    expect(bridge.calls).toEqual(["git_diff", "git_history"]);
    finishHistory([STEP]);
    const workspace = await read;

    expect(bridge.calls).toEqual(["git_diff", "git_history", "git_status"]);
    expect(workspace?.history).toEqual([STEP]);
  });

  it("reads the history again when the first read failed but the status finds a repository", async () => {
    bridge.gitHistory.mockRejectedValueOnce("git-command-failed").mockResolvedValueOnce([STEP]);
    bridge.gitStatus.mockResolvedValue(STATUS);
    bridge.gitDiff.mockResolvedValue({ count: 0, files: [], diff: "", tooLarge: false });

    const workspace = await readGitWorkspace("/repo/vault", 10);

    expect(bridge.calls.filter((call) => call !== "git_diff")).toEqual(["git_history", "git_status", "git_history"]);
    expect(workspace?.history).toEqual([STEP]);
  });

  it("keeps the summary and counts of the same git_diff reply as the list", async () => {
    const counts = { added: 0, modified: 1, deleted: 0, renamed: 0, total: 1 };
    const file = { path: "docs/a.md", status: "modified", kind: null, slug: "a", renamedFrom: null };
    bridge.gitHistory.mockResolvedValue([STEP]);
    bridge.gitStatus.mockResolvedValue(STATUS);
    bridge.gitDiff.mockResolvedValue({
      count: 1,
      files: [file],
      diff: "",
      tooLarge: false,
      summary: "ontology snapshot: ~1 updated (a)",
      counts,
    });

    const workspace = await readGitWorkspace("/repo/vault", 10);

    expect(workspace?.changes).toEqual([file]);
    expect(workspace?.summary).toBe("ontology snapshot: ~1 updated (a)");
    expect(workspace?.counts).toEqual(counts);
  });

  it("outside a repository answers with the status alone and no failed read", async () => {
    bridge.gitHistory.mockRejectedValue("not-a-repository");
    bridge.gitDiff.mockRejectedValue("not-a-repository");
    bridge.gitStatus.mockResolvedValue({ initialized: false });

    const workspace = await readGitWorkspace("/folder", 10);

    expect(workspace?.history).toEqual([]);
    expect(workspace?.summary).toBe("");
    expect(workspace?.counts.total).toBe(0);
    expect(workspace?.status.initialized).toBe(false);
  });
});
