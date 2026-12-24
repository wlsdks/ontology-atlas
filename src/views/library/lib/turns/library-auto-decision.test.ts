import { describe, expect, it, vi } from "vitest";

import type { VaultDoc } from "@/entities/docs-vault";
import type { PageJudgement, PageWriteRequest } from "@/features/library";

import { libraryAutoDecision } from "./library-auto-decision";
import { publishLiveLibraryFolder, readLiveLibraryFolder, type LiveLibraryFolder } from "./library-folder-mirror";

const ROOT = "/Users/probe/launch";
const SOURCE = "sources/architecture.docx";

const page = (fact: string) => `---\ntitle: Architecture\ncreated_by: agent:claude\ncompiled_at: 2026-09-06T10:00:00Z\nsources:\n  - ${SOURCE}\nsource_hash:\n  ${SOURCE}: 3b1f0a00000000000000000000000000000000000000000000000000000000ab\nstatus: draft\nsummary: Architecture.\n---\n\n## Summary\n\nArchitecture.\n\n## Facts\n\n- ${fact} [[src:${SOURCE}#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n`;

const write = (content: string, path = "wiki/architecture.md") => ({ filePath: `${ROOT}/${path}`, rawInput: { file_path: `${ROOT}/${path}`, content }, toolKind: "edit" });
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
  return vi.fn(async (_root: string, request: PageWriteRequest): Promise<PageJudgement> =>
    fits === null ? null : { path: "wiki/architecture.md", ok: fits, problems: fits ? [] : [{ code: "citation-target-missing", message: "x" }], text: String(request.rawInput.content ?? ""), before: null },
  );
}

const ASKS = { ask: true };
const FITS = { fits: "wiki/architecture.md" };

describe("what the Library says of a page write before the app's write rules", () => {
  it("leaves a page that fits to the app's write rules while the mode is auto, and keeps the next page on its card once it is ask", async () => {
    publishLiveLibraryFolder(folder());
    expect(await libraryAutoDecision(write(page("A fact.")), ROOT, readLiveLibraryFolder, judge(true))).toEqual(FITS);
    publishLiveLibraryFolder(folder({ writeMode: "ask" }));
    const asked = judge(true);
    expect(await libraryAutoDecision(write(page("A fact.")), ROOT, readLiveLibraryFolder, asked)).toEqual(ASKS);
    expect(asked).not.toHaveBeenCalled();
  });

  it.each([["the mode becomes ask", { writeMode: "ask" }], ["another folder is opened", { vaultRoot: "/Users/probe/other" }]] as const)(
    "asks when %s while the page is checked", async (_what, change) => {
      let live = folder();
      const fits = judge(true);
      const turning: typeof fits = vi.fn(async (...request) => { live = folder(change); return fits(...request); });
      expect(await libraryAutoDecision(write(page("A fact.")), ROOT, () => live, turning)).toEqual(ASKS);
      expect(turning).toHaveBeenCalled();
    },
  );

  it("leaves a write outside the wiki to the app's write rules while the mode is ask", async () => {
    expect(await libraryAutoDecision(write("x", "notes/plan.md"), ROOT, () => folder({ writeMode: "ask" }), judge(true))).toBeNull();
  });

  it("asks for a page the app judges unfit at the request, such as one whose cited source was deleted", async () => {
    const asked = judge(false);
    expect(await libraryAutoDecision(edit("A fact.", "A sharper fact."), ROOT, () => folder(), asked)).toEqual(ASKS);
    expect(asked).toHaveBeenCalledWith(ROOT, edit("A fact.", "A sharper fact."), undefined);
  });

  it("asks when the app gives no verdict, or the open folder is no longer the turn's", async () => {
    expect(await libraryAutoDecision(edit("A fact.", "Another."), ROOT, () => folder(), judge(null))).toEqual(ASKS);
    const asked = judge(true);
    expect(await libraryAutoDecision(write(page("A fact.")), ROOT, () => folder({ vaultRoot: "/Users/probe/other" }), asked)).toEqual(ASKS);
    expect(asked).not.toHaveBeenCalled();
  });

  it("asks when the check fails, as it does when the check is not back in time", async () => {
    expect(await libraryAutoDecision(write(page("A fact.")), ROOT, () => folder(), () => Promise.reject(new Error("folder-unreadable")))).toEqual(ASKS);
  });

  it.each([
    ["a saved answer", write(page("A fact."), "wiki/answers/plan.md")],
    ["a saved answer in a folder of another letter case", write(page("A fact."), "wiki/Answers/plan.md")],
    ["several files with a page among them", { ...write(page("A fact.")), statedPaths: [`${ROOT}/wiki/architecture.md`, `${ROOT}/notes/plan.md`] }],
    ["a page the request only lists, which may write another file too", { filePath: null, toolKind: "edit", rawInput: { content: page("A fact.") }, statedPaths: [`${ROOT}/wiki/architecture.md`] }],
  ])("asks for %s without a check, however well the text fits", async (_what, request) => {
    const asked = judge(true);
    expect(await libraryAutoDecision(request, ROOT, () => folder(), asked)).toEqual(ASKS);
    expect(asked).not.toHaveBeenCalled();
  });

  it.each(["auto", "ask"] as const)("asks the disk about a folder in another letter case while the mode is %s", async (writeMode) => {
    const spelled = write(page("A fact."), "Wiki/architecture.md");
    const live = folder({ writeMode });
    expect(await libraryAutoDecision(spelled, ROOT, () => live, judge(true)), "one folder").toEqual(writeMode === "auto" ? FITS : ASKS);
    expect(await libraryAutoDecision(spelled, ROOT, () => live, judge(null)), "the disk cannot say").toEqual(ASKS);
    expect(await libraryAutoDecision(spelled, ROOT, () => live, async () => "elsewhere"), "a folder of its own").toBeNull();
  });

  it("leaves a read or a deletion of a page to the app's own rules", async () => {
    for (const toolKind of ["read", "delete", "move"]) {
      expect(await libraryAutoDecision({ ...write(page("A fact.")), toolKind }, ROOT, () => folder(), judge(true)), toolKind).toBeNull();
    }
  });
});
