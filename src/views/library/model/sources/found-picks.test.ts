import { describe, expect, it } from "vitest";

import type { SourceCandidate } from "@/shared/lib/vault-folder/native-vault/source-discovery-protocol";

import { isTicked, NOTHING_TURNED, withAllInFolder, withTurned } from "./found-picks";

const file = (rootPath: string, relativePath: string): SourceCandidate => ({
  rootPath, rootLabel: rootPath.slice(1), relativePath, name: relativePath, extension: "md", size: 100, mtime: 0,
});
const own = [file("/notes", "plan.md"), file("/notes", "minutes.md")];
const code = file("/shop", "spec.pdf");

describe("which found documents are ticked", () => {
  it("starts with the folder's own documents in and a code folder's out", () => {
    expect(own.map((row) => isTicked(row, true, NOTHING_TURNED))).toEqual([true, true]);
    expect(isTicked(code, false, NOTHING_TURNED)).toBe(false);
  });

  it("turns one and back", () => {
    const once = withTurned(NOTHING_TURNED, own[0]!);
    expect(isTicked(own[0]!, true, once)).toBe(false);
    expect(isTicked(own[1]!, true, once)).toBe(true);
    expect(isTicked(own[0]!, true, withTurned(once, own[0]!))).toBe(true);
  });

  it("takes all of the folder's own out or in, and leaves a code folder's file as the person set it", () => {
    const picked = withTurned(NOTHING_TURNED, code);
    const cleared = withAllInFolder(picked, own, false);
    expect(own.some((row) => isTicked(row, true, cleared))).toBe(false);
    expect(isTicked(code, false, cleared)).toBe(true);
    expect(own.every((row) => isTicked(row, true, withAllInFolder(cleared, own, true)))).toBe(true);
  });
});
