import { describe, expect, it } from "vitest";

import { requestFromNativeOffer, requestFromNoteVault } from "./source-drop";

describe("a drop becomes a copy request", () => {
  it("counts the skipped files Rust counted but did not name", () => {
    const request = requestFromNativeOffer("/vault", {
      files: [],
      skipped: [{ relativePath: "keys/a.pem", reason: "secretName" }],
      skippedCounts: { secretName: 1_200, licence: 0, notDocument: 3, agentInstructions: 0, unread: 0 },
      totalBytes: 0,
      truncated: false,
      holdsOpenFolder: [],
    });
    expect(request.plan.skippedUnlisted).toEqual({ secretName: 1_199, notDocument: 3 });
  });
});

describe("a note-vault confirm becomes a copy request", () => {
  it("sends only the chosen files and counts what the vault did not give across all of it", () => {
    const request = requestFromNoteVault(
      "/vault",
      {
        skipped: [{ relativePath: "obsidian/notes/Board.canvas", reason: "notDocument" }],
        skippedCounts: { secretName: 0, licence: 0, notDocument: 2, agentInstructions: 0, unread: 0 },
        truncated: false,
      },
      [{ path: "/notes/Projects/Alpha.md", size: 120 }, { path: "/notes/Ideas.md", size: 30 }],
    );
    expect(request).toMatchObject({ files: 2, totalBytes: 150, holdsOpenFolder: [] });
    expect(request.plan.paths).toEqual(["/notes/Projects/Alpha.md", "/notes/Ideas.md"]);
    expect(request.plan.skipped).toEqual([{ name: "obsidian/notes/Board.canvas", reason: "notDocument" }]);
    expect(request.plan.skippedUnlisted).toEqual({ notDocument: 1 });
    expect(request.plan.truncatedAt).toBeUndefined();
    expect(request.plan.fromNoteVault).toBe(true);
  });
});
