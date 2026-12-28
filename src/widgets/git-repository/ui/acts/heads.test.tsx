import { render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { expect, it, vi } from "vitest";

import type { Stash } from "@/shared/contract/git-history";

import en from "../../../../../messages/en.json";
import type { BranchSaid, StashEnd } from "../../model/branch-acts";
import type { BranchActs } from "../../model/use-branch-acts";
import { StashHead } from "./StashHead";

const HASH = "5".repeat(40);
const stash: Stash = { hash: HASH, message: "feat/list", isNamed: true, branch: "feat/list", madeAt: null };

/** Every way an act around a stash can end, with what is known of it and nothing more. */
function headOf(ended: StashEnd, files: number | null = 7) {
  const said: BranchSaid = { kind: "stashed", stash: HASH, files: 7, ended };
  const acts = { running: null, waits: null, asked: null, said, dropped: [], left: [], toSee: null, pop: vi.fn(), drop: vi.fn() } as unknown as BranchActs;
  const { unmount } = render(
    <IntlProvider locale="en" messages={en} onError={(error) => { throw error; }}>
      <StashHead stash={stash} files={files} onBranch="feat/list" acts={acts} onSeeChanges={vi.fn()} />
    </IntlProvider>,
  );
  const head = screen.getByTestId("git-place-head").textContent ?? "";
  const presses = screen.queryAllByRole("button").map((button) => button.textContent);
  unmount();
  return { head, presses };
}

it("says why a switch did not follow, on which branch the person still is, and offers Pop alone", () => {
  const { head, presses } = headOf({ kind: "not-switched", because: { kind: "disk-full" }, left: [] });
  expect(head).toContain("7 stashed files");
  expect(head).toContain("All 7 are in this stash.PopThe switch did not happen.You are still on feat/list.The disk was full.Pop puts them back in Changes.");
  expect(presses).toEqual(["Pop"]);
  expect(headOf({ kind: "not-switched", because: { kind: "not-known" }, left: ["a.ts"] }).head).toContain("Still in the folder: a.ts");
  // Who kept the switch from happening is one fact, what still lies there another.
  expect(headOf({ kind: "not-switched", because: { kind: "being-written", files: ["a.ts"] }, left: ["a.ts", "b.ts"] }).head).toContain("Another program saved these files: a.tsStill in the folder: a.ts, b.ts");
  expect(headOf({ kind: "not-switched", because: { kind: "unwritable", files: [] }, left: [] }).head).toContain("Git could not write to the folder.");
  expect(headOf({ kind: "not-switched", because: { kind: "in-way", files: ["b.ts"] }, left: [] }).head).toContain("These files would have been overwritten: b.ts");
});

it("after an unclear end tells only what was read: the branch where it moved, and never that the files did", () => {
  const moved = headOf({ kind: "unclear", asked: "main", here: { branch: "main", head: null } });
  expect(moved.head).toContain("The branch is now main.Atlas could not confirm that every file in the folder changed too.");
  expect(moved.presses).toEqual(["See Changes", "Pop"]);
  expect(headOf({ kind: "unclear", asked: "main", here: { branch: "feat/list", head: null } }).head).toContain("You are still on feat/list.");
  const unread = headOf({ kind: "unclear", asked: "main", here: null });
  expect(unread.head).not.toMatch(/branch is now|still on/);
  expect(headOf({ kind: "unclear", asked: null, here: null }).head).toContain("Atlas could not confirm that every file left the folder.");
});

it("says that the files are safe only once the stash was read", () => {
  const { head } = headOf({ kind: "unclear", asked: "main", here: null }, null);
  expect(head).not.toContain("in this stash");
});
