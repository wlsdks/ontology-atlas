import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TauriSourceImportResult } from "@/shared/lib/vault-folder/native-vault/tauri-library-sources";
import { startSourceCopy, summarizeAddSources } from "./add-sources";

const bridge = vi.hoisted(() => ({ offered: vi.fn() }));
vi.mock("@/shared/lib/vault-folder/native-vault/tauri-library-sources", () => ({
  importTauriOfferedSources: bridge.offered,
  stopTauriSourceImport: vi.fn(),
  importTauriSourceFiles: vi.fn(),
  pickTauriSourceFiles: vi.fn(),
}));

const row = (name: string, status: TauriSourceImportResult["status"]): TauriSourceImportResult => ({
  pickedName: name,
  status,
  relativePath: status === "failed" ? null : `sources/obsidian/vault/${name}`,
  sha256: null,
  size: 3,
  reason: status === "failed" ? "source-unreadable" : null,
});

beforeEach(() => bridge.offered.mockReset());

describe("a note vault brought again", () => {
  it("counts a replaced copy as copied, in the copy line and in the toast", async () => {
    bridge.offered.mockResolvedValueOnce([row("Edited.md", "replaced"), row("New.md", "added"), row("Locked.md", "failed")]);
    const job = await startSourceCopy("note-vault-again", {
      rootPath: "/vault",
      paths: ["/notes/Edited.md", "/notes/New.md", "/notes/Locked.md"],
      skipped: [],
    });
    expect(job).toMatchObject({ phase: "done", added: 2, failureReason: "source-unreadable" });
    expect(job?.skipped).toEqual([]);

    const outcome = { results: [row("Edited.md", "replaced"), row("Same.md", "duplicate")], cancelled: false };
    expect(summarizeAddSources(outcome)).toEqual({ added: 1, duplicate: 1, failed: 0 });
  });
});
