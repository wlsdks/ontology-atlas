import { describe, expect, it } from "vitest";
import type { TauriSourceImportResult } from "@/shared/lib/vault-folder/native-vault/tauri-library-sources";
import { summarizeAddSources, tallyCopy } from "./add-sources";

const row = (name: string, status: TauriSourceImportResult["status"]): TauriSourceImportResult => ({
  pickedName: name,
  status,
  relativePath: status === "failed" ? null : `sources/obsidian/vault/${name}`,
  sha256: null,
  size: 3,
  reason: status === "failed" ? "source-unreadable" : null,
});

describe("a note vault brought again", () => {
  it("counts a replaced copy as copied, in the copy line and in the toast", () => {
    const copy = tallyCopy([row("Edited.md", "replaced"), row("New.md", "added"), row("Locked.md", "failed")], [], []);
    expect(copy).toEqual({ added: 2, skipped: [], failed: [{ name: "Locked.md", reason: "source-unreadable" }] });

    const outcome = { results: [row("Edited.md", "replaced"), row("Same.md", "duplicate")], importId: null, cancelled: false };
    expect(summarizeAddSources(outcome)).toEqual({ added: 1, duplicate: 1, failed: 0 });
  });
});
