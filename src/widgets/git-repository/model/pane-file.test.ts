import { expect, it } from "vitest";

import changes from "../../../../tests/fixtures/git-screen/git_repository_changes.json";
import recorded from "../../../../tests/fixtures/git-screen/git_stopped.json";
import type { GitChangedRow } from "@/shared/lib/git/repository/changes";
import type { GitStopped } from "@/shared/lib/git/repository/merge";
import { fileOfConflict } from "./pane-file";

const row = (changes.find((each) => each.state === "merge")!.answer as { rows: GitChangedRow[] }).rows.find((each) => each.change === "conflict")!;
const conflict = (state: string, path: string) => (recorded.find((each) => each.state === state)!.answer as GitStopped).files.find((each) => each.path === path)!;

it("reads a text settled by hand as any changed file, and every other conflict by its sides", () => {
  expect(fileOfConflict(conflict("all settled", "map/orders.md"), row)).toMatchObject({ hasLines: true, added: row.added, removed: row.removed, stamp: row.stamp, row: null });
  expect(fileOfConflict(conflict("every shape", "map/orders.md"), row)).toMatchObject({ hasLines: false, added: null });
  expect(fileOfConflict(conflict("all settled", "cover.png"), row).hasLines).toBe(false);
});

it("asks for no lines of a file that is again as the last commit has it", () => {
  expect(fileOfConflict(conflict("all settled", "map/orders.md"), undefined).hasLines).toBe(false);
});
