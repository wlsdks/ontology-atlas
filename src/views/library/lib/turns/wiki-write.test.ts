import { describe, expect, it } from "vitest";

import { wikiWriteOf, type NamedWrite } from "./wiki-write";

const ROOT = "/Users/probe/launch";
const PAGE = `${ROOT}/wiki/plan.md`;
const NOTE = `${ROOT}/notes/plan.md`;

const edit = (filePath: string, more: Partial<NamedWrite> = {}): NamedWrite => ({ filePath, toolKind: "edit", rawInput: { file_path: filePath, content: "x" }, ...more });
/** An edit as Codex asks it: no path argument, only its own list of files. */
const listed = (...statedPaths: string[]): NamedWrite => ({ filePath: null, toolKind: "edit", rawInput: {}, statedPaths });
const page = (filePath: string, path = "wiki/plan.md", sameFolder = true) => ({ state: "page", path, filePath, sameFolder });

describe("which requests write a wiki page", () => {
  it.each([
    ["the page's own path", PAGE, "wiki/plan.md"],
    ["a folder inside the wiki", `${ROOT}/wiki/deep/plan.md`, "wiki/deep/plan.md"],
    ["an empty step before the folder", `${ROOT}//wiki/plan.md`, "wiki/plan.md"],
    ["a dot step before the folder", `${ROOT}/./wiki/plan.md`, "wiki/plan.md"],
    ["empty and dot steps inside it", `${ROOT}/wiki/.//plan.md`, "wiki/plan.md"],
    ["the extension in capitals", `${ROOT}/wiki/plan.MD`, "wiki/plan.MD"],
  ])("reads %s as that page", (_what, filePath, path) => {
    expect(wikiWriteOf(edit(filePath), ROOT)).toEqual(page(filePath, path));
    expect(wikiWriteOf(edit(filePath), `${ROOT}/`)).toEqual(page(filePath, path));
  });

  it.each(["Wiki", "WIKI", "wi\u212Ai"])("leaves it to the disk whether %s is the wiki folder", (folder) => {
    const filePath = `${ROOT}/${folder}/plan.md`;
    expect(wikiWriteOf(edit(filePath), ROOT)).toEqual(page(filePath, "wiki/plan.md", false));
  });

  it("reads a page the request names only in its own list, and one named in both places once", () => {
    expect(wikiWriteOf(listed(PAGE), ROOT)).toEqual(page(PAGE));
    expect(wikiWriteOf(edit(PAGE, { statedPaths: [PAGE, `${ROOT}/./wiki/plan.md`] }), ROOT)).toEqual(page(PAGE));
  });

  it.each<[string, NamedWrite, string]>([
    ["an edit of a page and a note", listed(NOTE, PAGE), "wiki/plan.md"],
    ["an edit of two pages", listed(PAGE, `${ROOT}/wiki/other.md`), "wiki/plan.md"],
    ["an edit that leads with a note and lists a page", edit(NOTE, { statedPaths: [NOTE, PAGE] }), "wiki/plan.md"],
    ["an edit whose path arguments name two files", edit(PAGE, { rawInput: { file_path: PAGE, path: NOTE } }), "wiki/plan.md"],
    ["a move into the wiki", { filePath: PAGE, toolKind: "move", rawInput: { path: PAGE } }, "wiki/plan.md"],
    ["a move that names its target under a key of its own", { filePath: NOTE, toolKind: "move", rawInput: { path: NOTE, destination: PAGE } }, "wiki/plan.md"],
    ["a path that climbs into the wiki", edit(`${ROOT}/notes/../wiki/plan.md`), `${ROOT}/notes/../wiki/plan.md`],
    ["a path that climbs out of the wiki", edit(`${ROOT}/wiki/../plan.md`), `${ROOT}/wiki/../plan.md`],
    ["a backslash some disks read as a folder", edit(`${ROOT}/wiki\\plan.md`), "wiki/plan.md"],
  ])("answers for no check on %s", (_what, request, path) => {
    expect(wikiWriteOf(request, ROOT)).toEqual({ state: "unjudged", path });
  });

  it.each<[string, NamedWrite]>([
    ["a note", edit(NOTE)],
    ["a note whose path climbs", edit(`${ROOT}/notes/../plan.md`)],
    ["another file in the wiki folder", edit(`${ROOT}/wiki/plan.pdf`)],
    ["a folder whose name only starts so", edit(`${ROOT}/wikis/plan.md`)],
    ["a page of another folder", edit("/elsewhere/wiki/plan.md")],
    ["a connector's own path", edit("wiki/plan.md")],
    ["a request that names no file", listed()],
    ["a move between notes", { filePath: NOTE, toolKind: "move", rawInput: { path: NOTE, destination: `${ROOT}/plan.md` } }],
    ...["read", "search", "fetch", "think", "delete", "execute"].map((toolKind): [string, NamedWrite] => [`a page named by a ${toolKind}`, edit(PAGE, { toolKind })]),
  ])("finds no wiki page in %s", (_what, request) => {
    expect(wikiWriteOf(request, ROOT)).toEqual({ state: "none" });
  });
});
