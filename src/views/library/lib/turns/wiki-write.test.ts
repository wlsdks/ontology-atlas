import { describe, expect, it } from "vitest";

import { writesOutsideTheWiki, type NamedWrite } from "./wiki-write";

const ROOT = "/Users/probe/launch";
const PAGE = `${ROOT}/wiki/plan.md`;
const NOTE = `${ROOT}/notes/plan.md`;

const edit = (filePath: string, more: Partial<NamedWrite> = {}): NamedWrite => ({ filePath, toolKind: "edit", rawInput: { file_path: filePath, content: "x" }, ...more });

describe("a write of the Library beside its wiki", () => {
  it.each<[string, NamedWrite]>([
    ["a note", edit(NOTE)],
    ["another file in the wiki folder", edit(`${ROOT}/wiki/plan.pdf`)],
    ["a folder whose name only starts so", edit(`${ROOT}/wikis/plan.md`)],
    ["a move between notes", { filePath: NOTE, toolKind: "move", rawInput: { path: NOTE, destination: `${ROOT}/plan.md` } }],
  ])("is %s", (_what, request) => {
    expect(writesOutsideTheWiki(request, ROOT)).toBe(true);
  });

  it.each<[string, NamedWrite]>([
    ["a page", edit(PAGE)],
    ["a page in a folder of the wiki", edit(`${ROOT}/wiki/deep/plan.md`)],
    ["a page spelled with empty and dot steps", edit(`${ROOT}//./wiki/.//plan.MD`)],
    ["a page in the folder spelled in capitals", edit(`${ROOT}/WIKI/plan.md`)],
    ["a page written along with a note", edit(NOTE, { statedPaths: [NOTE, PAGE] })],
    ["a move into the wiki, under a key of its own", { filePath: NOTE, toolKind: "move", rawInput: { path: NOTE, destination: PAGE } }],
    ["a path that climbs into the wiki", edit(`${ROOT}/notes/../wiki/plan.md`)],
    ["a file of another folder", edit("/elsewhere/notes/plan.md")],
    ["a request that names no file", { filePath: null, toolKind: "edit", rawInput: {} }],
    ...["read", "search", "fetch", "think", "delete", "execute"].map((toolKind): [string, NamedWrite] => [`a note named by a ${toolKind}`, edit(NOTE, { toolKind })]),
  ])("is not %s", (_what, request) => {
    expect(writesOutsideTheWiki(request, ROOT)).toBe(false);
  });
});
