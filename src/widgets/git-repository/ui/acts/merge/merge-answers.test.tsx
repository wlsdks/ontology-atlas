import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BranchMerged, BranchRefusal, MergeLooked, MergeUndone } from "@/shared/contract/branch-acts";
import type { GitStatusResult } from "@/shared/lib/git/tauri-git";

import en from "../../../../../../messages/en.json";
import { placeId, type GitPlace } from "../../../lib/git-place";
import { branchActs } from "../../../model/branch-acts";
import { useBranchActs } from "../../../model/use-branch-acts";
import { useKnownChangedFileCount } from "../../../model/use-changed-file-count";
import { useMerge } from "../../../model/use-merge";
import { useFoundAside } from "../../../model/found-aside";
import { FoundAsideNotice } from "../FoundAsideNotice";
import { StashHead } from "../StashHead";
import { MergeNoticeCard } from "./MergeNoticeCard";
import { MergeQuestion } from "./MergeQuestion";
import { useMergeSaid } from "./use-merge-said";

const rust = vi.hoisted(() => ({ countForMerge: vi.fn(), lookAtMerge: vi.fn(), mergeBranch: vi.fn(), lastMerge: vi.fn(), undoMerge: vi.fn(), stop: vi.fn(async () => true) }));
const git = vi.hoisted(() => ({ gitChangedFileCount: vi.fn(async (): Promise<number | null> => null) }));
vi.mock("@/shared/lib/git/tauri-git", async (importOriginal) => ({ ...(await importOriginal<object>()), ...git }));
vi.mock("@/shared/lib/git/repository/branch-acts", async (importOriginal) => ({ ...(await importOriginal<object>()), ...rust }));
vi.mock("@/shared/lib/git/repository/commit", async (importOriginal) => ({ ...(await importOriginal<object>()), gitCommitStop: rust.stop }));

const BEFORE = "a".repeat(40);
const MERGED = "b".repeat(40);
const THEIRS = "c".repeat(40);
const STASH = "5".repeat(40);
const none = { total: 0, names: [] };
const here = { branch: "main", head: BEFORE };
const clean: MergeLooked = { here, commit: THEIRS, commits: 7, brings: { kind: "merge", files: 25, conflicts: none, undecided: none }, against: null };
const merged: Extract<BranchMerged, { kind: "merged" }> = { kind: "merged", how: "merge", before: BEFORE, commit: MERGED, elsewhere: null, files: 25, notWritten: [], kept: [] };
const kept = [{ name: "src/a.ts", heldBy: "/repo/.git/atlas/a", isNote: false }];
const givenUp: Extract<BranchMerged, { kind: "given-up" }> = { kind: "given-up", left: [], kept: [], changed: [], said: [] };

let folder = "";
let made = 0;
const opened = vi.fn((place: GitPlace) => void place);
const refused = vi.fn((words: string) => void words);
/** Where the branch stands, as the page reads it after an act. */
let head = BEFORE;
let on = "main";

function Page() {
  const status = { initialized: true, repoRoot: folder, branch: on, detached: false, headHash: head, operation: null } as unknown as GitStatusResult;
  const acts = useBranchActs({ vaultPath: folder, status, here: [], isBusy: false, refresh: async () => undefined, isOnScreen: () => true, onOpen: opened, onRenamed: () => {}, onRefused: refused, onBegin: () => {}, failureLookup: () => undefined });
  const merge = useMerge({ vaultPath: folder, mine: "main", uncommitted: useKnownChangedFileCount(folder) ?? 3, acts, failureLookup: () => undefined });
  const said = useMergeSaid(folder, acts, { ...status, headHash: acts.said?.kind === "merged" ? acts.said.commit : head });
  const found = useFoundAside({ vaultPath: null, top: folder, readAgain: async () => undefined });
  return (
    <>
      {found ? <FoundAsideNotice notice={found} onOpenStash={() => {}} onClose={() => {}} /> : null}
      <button type="button" onClick={() => merge.ask({ name: "feat/theirs", from: { kind: "local", branch: "feat/theirs" } })}>ask</button>
      <MergeQuestion vaultPath={folder} asked={merge.asked} onMerge={() => void merge.go()} onStop={merge.stop} onCancel={merge.cancel} onAgain={merge.again} onSee={() => {}} />
      {acts.mergeNotice ? <MergeNoticeCard notice={acts.mergeNotice} onClose={acts.closeMergeNotice} /> : null}
      {acts.said?.kind === "stashed" ? <StashHead stash={{ hash: STASH, message: "main", isNamed: false, branch: "main", madeAt: null }} files={3} onBranch="main" acts={acts} onSeeChanges={() => {}} /> : null}
      {said ? <p data-testid="said">{said.whole}{said.press}</p> : null}
    </>
  );
}

const button = (name: string) => screen.queryByRole("button", { name });
async function ask(looked: MergeLooked = clean) {
  rust.lookAtMerge.mockResolvedValue({ kind: "ok", value: looked });
  render(<IntlProvider locale="en" messages={en} onError={(error) => { throw error; }}><Page /></IntlProvider>);
  fireEvent.click(button("ask")!);
  return screen.findByRole("dialog");
}
async function mergeTo(answer: unknown, press = "Merge", looked = clean) {
  rust.mergeBranch.mockResolvedValue(answer);
  await ask(looked);
  await act(async () => fireEvent.click(button(press)!));
}
const places = () => opened.mock.calls.map(([place]) => placeId(place));

beforeEach(() => {
  folder = `/repo-${(made += 1)}`;
  head = BEFORE;
  on = "main";
  vi.clearAllMocks();
  rust.countForMerge.mockResolvedValue({ kind: "ok", value: { here, commit: THEIRS, commits: 7, leftFrom: "here", against: null } });
  rust.lastMerge.mockResolvedValue({ kind: "ok", value: { merge: { branch: "main", before: BEFORE, commit: MERGED, against: null } } });
});
afterEach(cleanup);

describe("a merge that was pressed", () => {
  it("opens History, says what came in, and is taken back by one press", async () => {
    await mergeTo(merged);
    expect(rust.mergeBranch).toHaveBeenCalledWith(folder, { from: { kind: "local", branch: "feat/theirs" }, commit: THEIRS, atConflict: "refuse", seen: here });
    expect(places()).toEqual(["history"]);
    await waitFor(() => expect(screen.getByTestId("said")).toHaveTextContent("Merged. 7 commits came in."));
    rust.undoMerge.mockResolvedValue({ kind: "undone", here, notWritten: [] } satisfies MergeUndone);
    await act(async () => fireEvent.click((await screen.findByRole("button", { name: "Undo merge" }))));
    expect(rust.undoMerge).toHaveBeenCalledWith(folder, { branch: "main", before: BEFORE, commit: MERGED });
    expect(screen.getByTestId("said")).toHaveTextContent("Merge undone");
    expect(button("Undo merge")).toBeNull();
  });

  it.each<[BranchRefusal, string]>([
    [{ kind: "not-the-last" }, "no longer the last thing"],
    [{ kind: "known-on-remote", on: "origin/main" }, "on the remote already (origin/main)"],
  ])("offers no way back where %o stands against it, and says why", async (against, words) => {
    rust.lastMerge.mockResolvedValue({ kind: "ok", value: { merge: { branch: "main", before: BEFORE, commit: MERGED, against } } });
    await mergeTo(merged);
    await waitFor(() => expect(screen.getByTestId("said")).toHaveTextContent(words));
    expect(button("Undo merge")).toBeNull();
  });

  it("says where only the files went back", async () => {
    await mergeTo(merged);
    rust.undoMerge.mockResolvedValue({ kind: "only-files", here: { branch: null, head: BEFORE }, notWritten: [] } satisfies MergeUndone);
    await act(async () => fireEvent.click((await screen.findByRole("button", { name: "Undo merge" }))));
    expect(refused).toHaveBeenLastCalledWith(expect.stringContaining("the branch may still have it"));
  });

  it.each<[string, MergeUndone, string[]]>([
    ["names what did not go back", { kind: "undone", here, notWritten: ["src/locked.ts"] }, ["The merge is undone, but these files did not go back", "src/locked.ts"]],
    ["says that nobody could look", { kind: "undone", here, notWritten: null }, ["The merge is undone, but Atlas could not check that every file went back"]],
    ["names it beside a branch that may have the merge", { kind: "only-files", here: { branch: null, head: BEFORE }, notWritten: ["src/locked.ts"] }, ["only partly undone", "The branch may still have the merge.", "These files did not go back:", "src/locked.ts"]],
  ])("%s after an undoing, and never says it was undone alone", async (_, answer, words) => {
    await mergeTo(merged);
    rust.undoMerge.mockResolvedValue(answer);
    await act(async () => fireEvent.click((await screen.findByRole("button", { name: "Undo merge" }))));
    const card = screen.getByTestId("git-merge-notice");
    for (const each of words) expect(card).toHaveTextContent(each);
    expect(screen.queryByTestId("said")).toBeNull();
  });

  it("names the branch it landed on where another program had switched, and claims no count for it", async () => {
    rust.mergeBranch.mockImplementation(async () => {
      on = "feat/other";
      return { ...merged, elsewhere: { branch: "feat/other", head: MERGED } } satisfies BranchMerged;
    });
    await ask();
    await act(async () => fireEvent.click(button("Merge")!));
    expect(screen.getByTestId("git-merge-notice")).toHaveTextContent("The merge landed on another branch: feat/other");
    await waitFor(() => expect(screen.getByTestId("said")).toHaveTextContent(/^Merged\./));
    expect(screen.getByTestId("said")).not.toHaveTextContent("came in");
    rust.undoMerge.mockResolvedValue({ kind: "undone", here, notWritten: [] } satisfies MergeUndone);
    await act(async () => fireEvent.click((await screen.findByRole("button", { name: "Undo merge" }))));
    expect(rust.undoMerge).toHaveBeenCalledWith(folder, { branch: "feat/other", before: BEFORE, commit: MERGED });
  });

  it("does not stand as merged under another branch, which got nothing", async () => {
    await mergeTo({ ...merged, elsewhere: { branch: "feat/other", head: MERGED } } satisfies BranchMerged);
    expect(screen.getByTestId("git-merge-notice")).toBeInTheDocument();
    expect(screen.queryByTestId("said")).toBeNull();
  });

  it("names the branch it stopped on, and the commit that is no branch", async () => {
    await mergeTo({ kind: "stopped", because: { kind: "by-person" }, elsewhere: { branch: null, head: BEFORE } } satisfies BranchMerged);
    expect(screen.getByTestId("git-merge-notice")).toHaveTextContent("The merge stopped on a commit, not on a branch");
    expect(places()).toEqual(["changes"]);
  });

  it("tells a note that nobody can read from a text of the person's without a name", async () => {
    await mergeTo({ ...merged, kept: [{ name: "", heldBy: "/repo/.git/atlas/lost", isNote: false }, { name: "", heldBy: "/repo/.git/atlas/note", isNote: true }] } satisfies BranchMerged);
    expect(screen.getByTestId("git-merge-kept")).toHaveTextContent("Only this file tells which file it was/repo/.git/atlas/lost");
    expect(screen.getByTestId("git-merge-kept")).not.toHaveTextContent("note");
    expect(screen.getByTestId("git-merge-notice")).toHaveTextContent("The note of an earlier act that was cut off could not be read/repo/.git/atlas/note");
  });

  it("names the files Git could not write and the texts it keeps, until the person closes them", async () => {
    await mergeTo({ ...merged, notWritten: ["src/locked.ts"], kept });
    const card = screen.getByTestId("git-merge-notice");
    expect(card).toHaveTextContent("Git could not change these files:src/locked.ts");
    expect(card).toHaveTextContent("/repo/.git/atlas/a");
    fireEvent.click(button("Close")!);
    expect(screen.queryByTestId("git-merge-notice")).toBeNull();
  });

  it("stops at conflicts only where they were shown, and leads to Changes", async () => {
    const clash: MergeLooked = { ...clean, brings: { kind: "merge", files: 9, conflicts: { total: 1, names: ["a.ts"] }, undecided: none } };
    await mergeTo({ kind: "stopped", because: { kind: "conflicts", files: ["a.ts"] }, elsewhere: null }, "Merge and fix conflicts", clash);
    expect(rust.mergeBranch.mock.calls[0]?.[1]).toMatchObject({ atConflict: "stop-there" });
    expect(places()).toEqual(["changes"]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("may stop at a file that a program of the person's own settings merges", async () => {
    await mergeTo(merged, "Merge", { ...clean, brings: { kind: "merge", files: 9, conflicts: none, undecided: { total: 1, names: ["a.ts"] } } });
    expect(rust.mergeBranch.mock.calls[0]?.[1]).toMatchObject({ atConflict: "stop-there" });
  });

  it.each([
    [{ kind: "no-commit", said: ["hook: no"] }, ["hook: no"]],
    [{ kind: "by-person" }, []],
  ])("leads to Changes with why there is no commit: %o", async (because, said) => {
    await mergeTo({ kind: "stopped", because, elsewhere: null });
    expect(places()).toEqual(["changes"]);
    expect(branchActs.of(folder).said).toEqual({ kind: "merge-stopped", because: because.kind, said });
  });

  it("says that nothing changed after it was taken back", async () => {
    await mergeTo({ kind: "taken-back" });
    expect(refused).toHaveBeenCalledWith("Not merged. Everything is as it was.");
    expect(opened).not.toHaveBeenCalled();
  });

  it("opens the stash that holds the edits, with what still lies in the folder and in Git's own", async () => {
    await mergeTo({ kind: "only-stashed", stash: STASH, left: ["b.ts"], kept, said: ["fatal: no room"] });
    expect(places()).toEqual([`stash:${STASH}`]);
    const stash = screen.getByTestId("git-place-head");
    for (const words of ["Your changes to files Git already tracks are in Stashes.", "Still in the folder: b.ts", "The text these files had before is kept here:", "/repo/.git/atlas/a", "fatal: no room"]) expect(stash).toHaveTextContent(words);
    expect(button("Pop")).toBeEnabled();
  });

  it("says that nothing happened, with the words of Git, where a merge was given up and left nothing", async () => {
    await mergeTo({ ...givenUp, said: ["fatal: cannot lock ref"] });
    const card = screen.getByTestId("git-merge-notice");
    expect(card).toHaveTextContent("Git gave up the mergefatal: cannot lock refNothing was merged and nothing changed.");
  });

  it("closes for edits that an earlier merge left, and names their stash", async () => {
    await mergeTo({ kind: "refused", why: { kind: "found-aside", found: { back: [], beside: [], kept: [], stashes: [STASH] } } } satisfies BranchMerged);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opened).not.toHaveBeenCalled();
    expect(screen.getByTestId("git-found-aside")).toHaveTextContent("Press again to go on.");
  });

  it("claims that the edits are as they were only where no text is kept", async () => {
    await mergeTo({ ...givenUp, left: ["new.ts"] });
    const card = screen.getByTestId("git-merge-notice");
    expect(card).toHaveTextContent("Git gave up the mergeYour uncommitted changes are as they were.The merge that was given up left these files behind. They are not your work:new.ts");
    cleanup();
    folder = `${folder}-again`;
    await mergeTo({ ...givenUp, kept, said: ["error: lock"] });
    expect(screen.getByTestId("git-merge-notice")).toHaveTextContent("These files could not be put back.");
    expect(screen.getByTestId("git-merge-notice")).not.toHaveTextContent("as they were");
  });

  it("keeps files that may be somebody's work apart from what Git left, and claims nothing of the rest", async () => {
    await mergeTo({ ...givenUp, left: ["new.ts"], changed: ["staged.ts"] });
    expect(screen.getByTestId("git-merge-changed")).toHaveTextContent(/^staged\.ts$/);
    expect(screen.getByTestId("git-merge-left")).toHaveTextContent(/^new\.ts$/);
    const card = screen.getByTestId("git-merge-notice");
    expect(card).toHaveTextContent("They may be somebody's work, so they were left as they are:");
    expect(card).not.toHaveTextContent(/nothing changed|uncommitted changes are as they were|delete/i);
  });

  it.each<[BranchRefusal, string]>([
    [{ kind: "other-moved", branch: "feat/theirs", commit: MERGED }, "This branch changed since you looked: feat/theirs."],
    [{ kind: "conflicts", files: ["a.ts"] }, "These files conflict: a.ts."],
    [{ kind: "in-way", changed: ["a.ts"], new: [], ignored: [] }, "would overwrite this uncommitted file"],
  ])("keeps the window for %o, says why, and offers another look", async (why, words) => {
    await mergeTo({ kind: "refused", why });
    expect(screen.getByRole("dialog")).toHaveTextContent(words);
    expect(button("Merge")).toBeNull();
    rust.lookAtMerge.mockResolvedValue({ kind: "ok", value: clean });
    await act(async () => fireEvent.click(button("Check again")!));
    expect(button("Merge")).toBeInTheDocument();
    expect(opened).not.toHaveBeenCalled();
  });
});

it("stands with Stop while Git is at work, and comes back to it when it is asked for again", async () => {
  let end: (answer: unknown) => void = () => {};
  rust.mergeBranch.mockReturnValue(new Promise((resolve) => (end = resolve)));
  await ask();
  await act(async () => fireEvent.click(button("Merge")!));
  expect(button("Cancel")).toBeNull();
  fireEvent.click(button("Stop")!);
  expect(rust.stop).toHaveBeenCalledWith(folder);
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(button("ask")!);
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
  expect(rust.lookAtMerge).toHaveBeenCalledOnce();
  await act(async () => end({ kind: "taken-back" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

describe("before the press", () => {
  it.each<[BranchRefusal, string]>([
    [{ kind: "already-in", branch: "feat/theirs" }, "All its commits are here already: feat/theirs"],
    [{ kind: "on-no-branch" }, "You are on a commit, not on a branch."],
    [{ kind: "only-forward" }, "Your Git settings allow no merge commit"],
    [{ kind: "unrelated" }, "The two branches share no commit"],
    [{ kind: "own-merge", files: ["a.lock"] }, "which Atlas does not run: a.lock."],
    [{ kind: "not-foreseen", because: { kind: "setting", setting: "merge.renames" } }, "does not start it: merge.renames."],
    [{ kind: "not-foreseen", because: { kind: "git-too-old" } }, "This computer's Git is too old"],
    [{ kind: "not-foreseen", because: { kind: "not-fetched", files: ["a.bin"] } }, "are not on this computer, so the merge was not started: a.bin."],
  ])("offers no Merge against %o, and says it whole", async (against, words) => {
    const dialog = await ask({ ...clean, against });
    await waitFor(() => expect(dialog).toHaveTextContent(words));
    expect(screen.getAllByRole("button").map((each) => each.textContent)).toEqual(expect.not.arrayContaining(["Merge", "Check again"]));
  });

  it("tells what an earlier merge left from work to commit, by its files, and counts again once they are gone", async () => {
    const dialog = await ask({ ...clean, against: { kind: "left-by-merge", files: ["new.ts"] } });
    await waitFor(() => expect(dialog).toHaveTextContent("An earlier merge wrote this file, and it was left behind as that merge wrote it. Nothing in it is your work"));
    expect(screen.getByTestId("git-question-files")).toHaveTextContent("new.ts");
    expect(dialog).not.toHaveTextContent(/commit it|commit them/i);
    expect(button("Merge")).toBeNull();
    await waitFor(() => expect(dialog).toHaveTextContent("3 uncommitted files"));
    git.gitChangedFileCount.mockResolvedValue(1);
    rust.lookAtMerge.mockResolvedValue({ kind: "ok", value: clean });
    await act(async () => fireEvent.click(button("Check again")!));
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent("Your 1 uncommitted file stays as it is."));
  });

  it("puts edits of an earlier act in Stashes under a press that does not say Merge", async () => {
    rust.mergeBranch.mockResolvedValue({ kind: "refused", why: { kind: "found-aside", found: { back: [], beside: [], kept: [], stashes: [STASH] } } });
    const dialog = await ask({ ...clean, against: { kind: "edits-aside", commits: [STASH] } });
    await waitFor(() => expect(dialog).toHaveTextContent("still only in a commit"));
    expect(button("Merge")).toBeNull();
    rust.lookAtMerge.mockResolvedValue({ kind: "ok", value: clean });
    await act(async () => fireEvent.click(button("Put in Stashes")!));
    expect(rust.mergeBranch).toHaveBeenCalledOnce();
    expect(screen.getByRole("dialog")).toHaveTextContent("This merges without conflicts");
    expect(button("Merge")).toBeEnabled();
    expect(screen.getByTestId("git-found-aside")).toHaveTextContent("All the changes are in Stashes.");
    expect(screen.getByTestId("git-found-aside")).not.toHaveTextContent("Press again");
  });

  it("leads to the name and email that the commit needs", async () => {
    await ask({ ...clean, against: { kind: "no-identity" } });
    await act(async () => fireEvent.click(await screen.findByRole("button", { name: "Fill in name and email" })));
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveFocus();
  });
});
