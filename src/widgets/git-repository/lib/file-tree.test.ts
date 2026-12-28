import { expect, it } from "vitest";

import { goneFile } from "../model/pane-file";
import { fileTree, filesInOrder, foldersOver, treeRows } from "./file-tree";

const tree = fileTree(["src/b/deep/er/two.ts", "README.md", "src/b/deep/er/one.ts", "src/a.ts", "docs/x/y.md"].map(goneFile));
const shown = (isOpen: (path: string) => boolean) =>
  treeRows(tree, isOpen).map((row) => `${"  ".repeat(row.depth)}${row.kind === "folder" ? `${row.folder.name} (${row.folder.count})` : row.file.path}`);

it("puts folders first, by name, and folds a folder that holds one folder alone into it", () => {
  expect(shown(() => true)).toEqual([
    "docs/x (1)", "  docs/x/y.md", "src (3)", "  b/deep/er (2)", "    src/b/deep/er/one.ts", "    src/b/deep/er/two.ts", "  src/a.ts", "README.md",
  ]);
});

it("reads the files in the order it shows them, also those of a closed folder", () => {
  expect(shown((path) => path === "src")).toEqual(["docs/x (1)", "src (3)", "  b/deep/er (2)", "  src/a.ts", "README.md"]);
  expect(filesInOrder(tree).map((file) => file.path)).toEqual(["docs/x/y.md", "src/b/deep/er/one.ts", "src/b/deep/er/two.ts", "src/a.ts", "README.md"]);
});

it("names the folders over a file as the tree has them", () => {
  expect(foldersOver(tree, "src/b/deep/er/one.ts")).toEqual(["src", "src/b/deep/er"]);
  expect(foldersOver(tree, "README.md")).toEqual([]);
});
