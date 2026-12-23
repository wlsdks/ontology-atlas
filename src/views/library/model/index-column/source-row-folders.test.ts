import { expect, it } from "vitest";

import type { LibrarySourceRow } from "@/entities/docs-vault";

import { sourceRowFolders } from "./source-row-folders";

const rowsOf = (...paths: string[]) =>
  paths.map((path) => ({ path, name: path.split("/").pop()!, format: "md", bytes: 1, mtime: 0, state: "not-compiled", citedBy: [] }) as LibrarySourceRow);
const said = (...paths: string[]) => {
  const rows = rowsOf(...paths);
  return rows.map(sourceRowFolders(rows).folderOf);
};

it("says nothing of a folder that holds every source", () => {
  expect(said("sources/obsidian/shop/a.md", "sources/obsidian/shop/b.md")).toEqual([null, null]);
});

it("names each folder from where the paths part", () => {
  expect(said("sources/obsidian/shop/a.md", "sources/obsidian/shop/rules/a.md", "sources/obsidian/shop/rules/2025/b.md")).toEqual([null, "rules", "rules/2025"]);
  expect(said("sources/shop/a.md", "sources/shopping/b.md")).toEqual(["shop", "shopping"]);
});

it("keeps the whole folder beside a source that has none", () => {
  expect(said("sources/a.md", "sources/obsidian/shop/b.md")).toEqual([null, "obsidian/shop"]);
});

it("tells the names two sources share", () => {
  const rows = rowsOf("sources/x/a.md", "sources/y/a.md", "sources/y/b.md");
  expect(rows.map(sourceRowFolders(rows).isNameShared)).toEqual([true, true, false]);
});
