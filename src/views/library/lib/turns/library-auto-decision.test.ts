import { describe, expect, it, vi } from "vitest";

import type { VaultDoc } from "@/entities/docs-vault";

import { libraryAutoDecision, type LibraryWriteRequest } from "./library-auto-decision";
import { publishLiveLibraryFolder, readLiveLibraryFolder, type LiveLibraryFolder } from "./library-folder-mirror";

const ROOT = "/Users/probe/launch";
const SOURCE = "sources/architecture.docx";

const page = (fact: string) => `---\ntitle: Architecture\ncreated_by: agent:claude\ncompiled_at: 2026-09-06T10:00:00Z\nsources:\n  - ${SOURCE}\nsource_hash:\n  ${SOURCE}: 3b1f0a00000000000000000000000000000000000000000000000000000000ab\nstatus: draft\nsummary: Architecture.\n---\n\n## Summary\n\nArchitecture.\n\n## Facts\n\n- ${fact} [[src:${SOURCE}#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n`;

const write = (content: string) => ({ filePath: `${ROOT}/wiki/architecture.md`, rawInput: { file_path: `${ROOT}/wiki/architecture.md`, content }, toolKind: "edit" });
const edit = (oldString: string, newString: string) => ({
  filePath: `${ROOT}/wiki/architecture.md`,
  rawInput: { file_path: `${ROOT}/wiki/architecture.md`, old_string: oldString, new_string: newString },
  toolKind: "edit",
});

const folder = (change: Partial<LiveLibraryFolder> = {}): LiveLibraryFolder => ({
  vaultRoot: ROOT,
  docs: [] as VaultDoc[],
  sources: [SOURCE],
  writeMode: "auto",
  ...change,
});

/** Rust's verdict as the folder on disk gives it: `fits` says whether the written page fits. */
function judge(fits: boolean | null) {
  return vi.fn(async (_root: string, request: LibraryWriteRequest) =>
    fits === null ? null : { path: "wiki/architecture.md", ok: fits, problems: fits ? [] : [{ code: "citation-target-missing", message: "x" }], text: String(request.rawInput.content ?? ""), before: null },
  );
}

describe("a Library page write answered without a card", () => {
  it("allows a page that fits while the mode is auto, and keeps the next page on its card once it is ask", async () => {
    publishLiveLibraryFolder(folder());
    expect(await libraryAutoDecision(write(page("A fact.")), ROOT, readLiveLibraryFolder(), judge(true))).toBe("wiki/architecture.md");
    publishLiveLibraryFolder(folder({ writeMode: "ask" }));
    const asked = judge(true);
    expect(await libraryAutoDecision(write(page("A fact.")), ROOT, readLiveLibraryFolder(), asked)).toEqual({ ask: true });
    expect(asked).not.toHaveBeenCalled();
  });

  it("leaves a write outside the wiki to the app's write rules while the mode is ask", async () => {
    const note = { filePath: `${ROOT}/notes/plan.md`, rawInput: { file_path: `${ROOT}/notes/plan.md`, content: "x" }, toolKind: "edit" };
    expect(await libraryAutoDecision(note, ROOT, folder({ writeMode: "ask" }), judge(true))).toBeNull();
  });

  it("asks for a page the app judges unfit at the request, such as one whose cited source was deleted", async () => {
    const asked = judge(false);
    expect(await libraryAutoDecision(edit("A fact.", "A sharper fact."), ROOT, folder(), asked)).toBeNull();
    expect(asked).toHaveBeenCalledWith(ROOT, edit("A fact.", "A sharper fact."));
  });

  it("asks when the app gives no verdict, or the open folder is no longer the turn's", async () => {
    expect(await libraryAutoDecision(edit("A fact.", "Another."), ROOT, folder(), judge(null))).toBeNull();
    const asked = judge(true);
    expect(await libraryAutoDecision(write(page("A fact.")), ROOT, folder({ vaultRoot: "/Users/probe/other" }), asked)).toBeNull();
    expect(asked).not.toHaveBeenCalled();
  });

  it("asks when the check fails, as it does when the check is not back in time", async () => {
    expect(await libraryAutoDecision(write(page("A fact.")), ROOT, folder(), () => Promise.reject(new Error("folder-unreadable")))).toBeNull();
  });
});
