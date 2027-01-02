// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p branch-acts --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** How many commits and files a branch would bring into the checked-out one, told at once. */
    merge_count: { kind: 'fetch'; input: MergeCountInput; output: MergeCounts; code: 'act-busy' | 'cannot-record' | 'git-command-failed' | 'git-conditional-settings' | 'git-filters-unread' | 'git-not-runnable' | 'git-read-timeout' | 'git-repo-missing' | 'git-repository-filter' | 'set-aside-lock-unusable' | 'starting' | 'target-changed' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** The merge that was the last move of the checked-out branch, and whether it can be taken back. */
    merge_last: { kind: 'fetch'; input: MergeLastInput; output: LastMerge; code: 'act-busy' | 'cannot-record' | 'git-command-failed' | 'git-conditional-settings' | 'git-filters-unread' | 'git-not-runnable' | 'git-read-timeout' | 'git-repo-missing' | 'git-repository-filter' | 'set-aside-lock-unusable' | 'starting' | 'target-changed' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** What merging a branch into the checked-out one would bring, and where it would stop. */
    merge_look: { kind: 'fetch'; input: MergeLookInput; output: MergeLooked; code: 'act-busy' | 'cannot-record' | 'git-command-failed' | 'git-conditional-settings' | 'git-filters-unread' | 'git-not-runnable' | 'git-read-timeout' | 'git-repo-missing' | 'git-repository-filter' | 'set-aside-lock-unusable' | 'starting' | 'target-changed' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Puts back what a stash press that was cut off had set aside, and tells where it is. */
    set_aside_found: { kind: 'fetch'; input: SetAsideFoundInput; output: FoundAside; code: 'act-busy' | 'cannot-record' | 'git-command-failed' | 'git-conditional-settings' | 'git-filters-unread' | 'git-not-runnable' | 'git-read-timeout' | 'git-repo-missing' | 'git-repository-filter' | 'set-aside-lock-unusable' | 'starting' | 'target-changed' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
  }
  interface Acts {
    /** Makes a branch from here or from another commit, and goes to it. */
    branch_create: { kind: 'act'; input: BranchCreateInput; shown: BranchActOffer; did: BranchSwitched; code: 'act-busy' | 'cannot-record' | 'git-command-failed' | 'git-conditional-settings' | 'git-filters-unread' | 'git-not-runnable' | 'git-read-timeout' | 'git-repo-missing' | 'git-repository-filter' | 'set-aside-lock-unusable' | 'starting' | 'target-changed' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Merges a branch into the checked-out one, as `git merge` does under the person's settings. */
    branch_merge: { kind: 'act'; input: BranchMergeInput; shown: BranchActOffer; did: BranchMerged; code: 'act-busy' | 'cannot-record' | 'git-command-failed' | 'git-conditional-settings' | 'git-filters-unread' | 'git-not-runnable' | 'git-read-timeout' | 'git-repo-missing' | 'git-repository-filter' | 'set-aside-lock-unusable' | 'starting' | 'target-changed' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Gives a local branch another name; the remote's branch of the old name stays and is no longer followed. */
    branch_rename: { kind: 'act'; input: BranchRenameInput; shown: BranchActOffer; did: BranchRenamed; code: 'act-busy' | 'cannot-record' | 'git-command-failed' | 'git-conditional-settings' | 'git-filters-unread' | 'git-not-runnable' | 'git-read-timeout' | 'git-repo-missing' | 'git-repository-filter' | 'set-aside-lock-unusable' | 'starting' | 'target-changed' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Goes to a local branch, or to one of a remote, made here under the same name. */
    branch_switch: { kind: 'act'; input: BranchSwitchInput; shown: BranchActOffer; did: BranchSwitched; code: 'act-busy' | 'cannot-record' | 'git-command-failed' | 'git-conditional-settings' | 'git-filters-unread' | 'git-not-runnable' | 'git-read-timeout' | 'git-repo-missing' | 'git-repository-filter' | 'set-aside-lock-unusable' | 'starting' | 'target-changed' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Deletes the names of local branches whose every commit the default branch has. */
    branches_delete: { kind: 'act'; input: BranchesDeleteInput; shown: BranchActOffer; did: BranchesDeleted; code: 'act-busy' | 'cannot-record' | 'git-command-failed' | 'git-conditional-settings' | 'git-filters-unread' | 'git-not-runnable' | 'git-read-timeout' | 'git-repo-missing' | 'git-repository-filter' | 'set-aside-lock-unusable' | 'starting' | 'target-changed' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Makes deleted branches again where they stood, each only while no branch has its name. */
    branches_restore: { kind: 'act'; input: BranchesRestoreInput; shown: BranchActOffer; did: BranchesRestored; code: 'act-busy' | 'cannot-record' | 'git-command-failed' | 'git-conditional-settings' | 'git-filters-unread' | 'git-not-runnable' | 'git-read-timeout' | 'git-repo-missing' | 'git-repository-filter' | 'set-aside-lock-unusable' | 'starting' | 'target-changed' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Takes the checked-out branch back to where the merge that was its last move found it. */
    merge_undo: { kind: 'act'; input: MergeUndoInput; shown: BranchActOffer; did: MergeUndone; code: 'act-busy' | 'cannot-record' | 'git-command-failed' | 'git-conditional-settings' | 'git-filters-unread' | 'git-not-runnable' | 'git-read-timeout' | 'git-repo-missing' | 'git-repository-filter' | 'set-aside-lock-unusable' | 'starting' | 'target-changed' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Takes one stash off the list; its commit can be stored again. */
    stash_drop: { kind: 'act'; input: StashDropInput; shown: BranchActOffer; did: StashDropped; code: 'act-busy' | 'cannot-record' | 'git-command-failed' | 'git-conditional-settings' | 'git-filters-unread' | 'git-not-runnable' | 'git-read-timeout' | 'git-repo-missing' | 'git-repository-filter' | 'set-aside-lock-unusable' | 'starting' | 'target-changed' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Puts changed and new files aside in a stash, ignored ones not. */
    stash_make: { kind: 'act'; input: StashMakeInput; shown: BranchActOffer; did: StashMade; code: 'act-busy' | 'cannot-record' | 'git-command-failed' | 'git-conditional-settings' | 'git-filters-unread' | 'git-not-runnable' | 'git-read-timeout' | 'git-repo-missing' | 'git-repository-filter' | 'set-aside-lock-unusable' | 'starting' | 'target-changed' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Puts a stash that was taken off the list on it again. */
    stash_restore: { kind: 'act'; input: StashRestoreInput; shown: BranchActOffer; did: StashRestored; code: 'act-busy' | 'cannot-record' | 'git-command-failed' | 'git-conditional-settings' | 'git-filters-unread' | 'git-not-runnable' | 'git-read-timeout' | 'git-repo-missing' | 'git-repository-filter' | 'set-aside-lock-unusable' | 'starting' | 'target-changed' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Brings the files of one stash back, and takes it off the list once all of it is there. */
    stash_return: { kind: 'act'; input: StashReturnInput; shown: BranchActOffer; did: StashReturned; code: 'act-busy' | 'cannot-record' | 'git-command-failed' | 'git-conditional-settings' | 'git-filters-unread' | 'git-not-runnable' | 'git-read-timeout' | 'git-repo-missing' | 'git-repository-filter' | 'set-aside-lock-unusable' | 'starting' | 'target-changed' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
  }
}

/**
 * The vault a caller names. It is opened only once it is granted, which is asked when a read runs and
 * never while the input decodes: decoding runs on the main thread, where a folder on a drive that
 * does not answer would freeze the window.
 */
export type AskedVault = string;

/**
 * What the press is for, where both sides changed the same lines.
 */
export type AtConflict = "refuse" | "stop-there";

/**
 * What a person is told before the press. Refused, there is nothing to press.
 */
export type BranchActOffer = { "kind": "ready" } | { "kind": "refused", why: BranchRefusal, };

/**
 * A local branch where the page showed it.
 */
export type BranchAsShown = { name: string,
/**
 * The full hash of its newest commit.
 */
hash: string, };

export type BranchCreateInput = { vaultPath: AskedVault, name: string, start: BranchStart, seen: HereAsShown, };

export type BranchMergeInput = { vaultPath: AskedVault, from: MergeFrom,
/**
 * Where the person saw that branch.
 */
commit: string, seen: HereAsShown, atConflict: AtConflict, };

export type BranchMerged = { "kind": "merged", how: MergeWay,
/**
 * Where the branch was as Git began, and where the merge brought it.
 */
before: string, commit: string,
/**
 * The branch it landed on, where another program had gone there since the press. `null`: the one
 * the person saw.
 */
elsewhere: Here | null,
/**
 * How many files that changed. `null` where nobody could count them.
 */
files: Count | null,
/**
 * Files of the merge that Git could not write or take away, as in a folder it may not change.
 * `null` where the files could not be looked at.
 */
notWritten: Array<string> | null,
/**
 * Texts of the person's that an earlier merge or Pull left in Git's folder when it was cut off.
 * Each merge that ends well names them until somebody takes them away.
 */
kept: Array<TextAside>, } | { "kind": "stopped", because: MergeStopped,
/**
 * As in `merged`.
 */
elsewhere: Here | null, } | { "kind": "taken-back" } | { "kind": "only-stashed", stash: string,
/**
 * What is uncommitted in the folder.
 */
left: Array<string>,
/**
 * Texts of files Git was told not to show or passes over, which no stash has: they lie in Git's
 * folder.
 */
kept: Array<TextAside>,
/**
 * The end of what Git wrote, which says why it gave up.
 */
said: Array<string>, } | { "kind": "given-up",
/**
 * Files Git left behind, uncommitted in the folder and no work of the person's.
 */
left: Array<string>,
/**
 * Files Git took away and whose places could not be given back, since another program wrote
 * there meanwhile or the disk refused. What stands there stays, and the text from before the
 * merge lies in Git's folder. Or the file went back in the very moment another program saved
 * it, and that program's text lies there.
 */
kept: Array<TextAside>,
/**
 * Files that another program wrote or staged meanwhile, or of which nobody can say what Git did.
 * They are as they were found, and may be somebody's work.
 */
changed: Array<string>,
/**
 * The end of what Git wrote, which says why it gave up.
 */
said: Array<string>, } | { "kind": "refused", why: BranchRefusal, };

/**
 * Files are named from the top of the repository, all of them; one that ends in `/` is a folder.
 */
export type BranchRefusal = { "kind": "moved", now: Here, } | { "kind": "already-here", branch: string, } | { "kind": "open-elsewhere", branch: string,
/**
 * That worktree's folder, in full.
 */
folder: string, } | { "kind": "in-way",
/**
 * Uncommitted changes that would be written over.
 */
changed: Array<string>,
/**
 * Files in no commit. A stash takes them along.
 */
new: Array<string>,
/**
 * Files Git ignores, or of a repository of their own: no stash holds them, and Git may write
 * over them unasked.
 */
ignored: Array<string>, } | { "kind": "left-by-merge", files: Array<string>, } | { "kind": "edits-aside", commits: Array<string>, } | { "kind": "clash", files: Array<string>, } | { "kind": "name-taken", branch: string, } | { "kind": "name-not-allowed", name: string, } | { "kind": "unfinished", operation: UnfinishedAct, } | { "kind": "unsettled", files: Array<string>, } | { "kind": "filtered", files: Array<string>, } | { "kind": "not-stashable", files: Array<string>, because: NotStashable, } | { "kind": "converted", files: Array<string>, } | { "kind": "being-written", files: Array<string>, } | { "kind": "marked", files: Array<string>, } | { "kind": "unmovable", files: Array<string>, } | { "kind": "found-aside", found: FoundAside, } | { "kind": "staged-here", files: Array<string>, } | { "kind": "not-fetched", files: Array<string>, } | { "kind": "branch-gone", branch: string, } | { "kind": "other-moved", branch: string, commit: string, } | { "kind": "already-in", branch: string, } | { "kind": "on-no-branch" } | { "kind": "conflicts", files: Array<string>, } | { "kind": "not-foreseen", because: NotForeseen, } | { "kind": "only-forward" } | { "kind": "unrelated" } | { "kind": "own-merge", files: Array<string>, } | { "kind": "no-identity" } | { "kind": "not-the-last" } | { "kind": "known-on-remote",
/**
 * `<remote>/<branch>`.
 */
on: string, } | { "kind": "noted-over", file: string, branch: string, } | { "kind": "commit-gone", commit: string, } | { "kind": "stash-gone", stash: string, } | { "kind": "no-commit" } | { "kind": "nothing-to-stash" } | { "kind": "locked", file: string, };

export type BranchRenameInput = { vaultPath: AskedVault, branch: string,
/**
 * What it is called from then on.
 */
name: string,
/**
 * The remote whose branch of the new name it follows again: what an earlier rename let go of.
 */
follow?: string | null, };

export type BranchRenamed = { "kind": "renamed", branch: string,
/**
 * What it was called.
 */
before: string,
/**
 * The remote whose branch of the earlier name it no longer follows, as Push sends only to
 * one of the same name.
 */
unfollowed: string | null, } | { "kind": "refused", why: BranchRefusal, };

export type BranchStart = { "kind": "here", } | { "kind": "at",
/**
 * Its full hash.
 */
commit: string, changes: ChangesGo, };

export type BranchSwitchInput = { vaultPath: AskedVault, to: SwitchTo, changes: ChangesGo, seen: HereAsShown, };

export type BranchSwitched = { "kind": "switched", branch: string,
/**
 * The commit of the stash the changes went into; `null` where none was made.
 */
stash: string | null,
/**
 * The repository has a `post-checkout` hook, and Atlas did not run it.
 */
isHookLeftOut: boolean,
/**
 * The commit that was checked out alone, where no branch, remote or tag has it: Git clears it
 * away one day, with the work in it, unless a branch is made at it.
 */
leftCommit: string | null,
/**
 * Files Git could not write, as in a folder it may not change: they still have the text of
 * the branch before. `null` where the files could not be looked at after the switch.
 */
notWritten: Array<string> | null, } | { "kind": "only-stashed", stash: string,
/**
 * What is uncommitted in the folder all the same, as another program wrote it meanwhile, and a file
 * that could not be proved to be back, by where it lies now.
 */
left: Array<string>, because: NotSwitched, } | { "kind": "unclear", stash: string,
/**
 * What is checked out after it; `null` where that cannot be read either.
 */
here: Here | null, } | { "kind": "refused", why: BranchRefusal, };

/**
 * A local branch and the full hash of its newest commit.
 */
export type BranchTip = { name: string, hash: string, };

export type BranchesDeleteInput = { vaultPath: AskedVault, branches: Array<BranchAsShown>, };

export type BranchesDeleted = { "kind": "deleted", deleted: Array<BranchTip>, left: Array<LeftBranch>, } | { "kind": "refused", why: BranchRefusal, };

export type BranchesRestoreInput = { vaultPath: AskedVault, branches: Array<BranchAsShown>, };

export type BranchesRestored = { "kind": "restored",
/**
 * Their names.
 */
restored: Array<string>, left: Array<NotBack>, } | { "kind": "refused", why: BranchRefusal, };

/**
 * What becomes of uncommitted changes on the way to another commit.
 */
export type ChangesGo = "bring" | "stash";

/**
 * How many.
 */
export type Count = number;

/**
 * The first 200 names, and how many there are.
 */
export type FilesNamed = { total: Count, names: Array<string>, };

/**
 * What a press that was cut off had set aside, and where it is now. All files are named from the top
 * of the repository.
 */
export type FoundAside = {
/**
 * These are as the person had them again; one that had been deleted is gone again.
 */
back: Array<string>,
/**
 * Something else had their places: they lie in the folder under these names.
 */
beside: Array<string>,
/**
 * Not put back, since another branch or commit is checked out or the disk refused: all that lie in
 * Atlas's folder under these names, also from an earlier time. Where the list of a press cannot be
 * read, its files have numbers for names.
 */
kept: Array<string>,
/**
 * Stashes on the list that hold the changes of such a press, whether or not they are in the folder
 * too. Where nothing is back, beside or kept, only they do.
 */
stashes: Array<string>, };

/**
 * What is checked out.
 */
export type Here = {
/**
 * `null` where a commit is checked out alone.
 */
branch: string | null,
/**
 * `null` before the first commit.
 */
head: string | null, };

/**
 * What the page showed as the person pressed.
 */
export type HereAsShown = {
/**
 * `null` where a commit is checked out alone.
 */
branch?: string | null,
/**
 * `null` before the first commit.
 */
head?: string | null, };

/**
 * Read from Git's own log of the branch, so it is the same after a restart.
 */
export type LastMerge = {
/**
 * `null` where the last move of the checked-out branch was no merge, or was a Pull.
 */
merge: MergeToUndo | null, };

/**
 * One that stands where it stood.
 */
export type LeftBranch = { name: string, because: NotDeleted, };

/**
 * Where the branch was made, by the logs Git keeps on this computer alone. Commits do not tell it.
 */
export type LeftFrom = "here" | "elsewhere" | "not-known";

export type MergeBrings = { "kind": "already-in" } | { "kind": "forward", files: Count, } | { "kind": "merge", files: Count,
/**
 * Where it would stop.
 */
conflicts: FilesNamed,
/**
 * A merge program of the person's own settings decides these, and no look starts one.
 */
undecided: FilesNamed, } | { "kind": "not-known", because: NotForeseen, };

export type MergeCountInput = { vaultPath: AskedVault, from: MergeFrom, };

export type MergeCounts = { here: Here, commit: string,
/**
 * The commits of the branch that the checked-out one lacks, merges among them. `null` where Git took
 * too long.
 */
commits: Count | null, leftFrom: LeftFrom,
/**
 * What stands against any merge of it: there is nothing to merge, or another act is under way.
 * `null` says nothing of its files.
 */
against: BranchRefusal | null, };

/**
 * The branch to merge in. Nothing is fetched for it.
 */
export type MergeFrom = { "kind": "local", branch: string, } | { "kind": "remote", remote: string, branch: string, };

export type MergeLastInput = { vaultPath: AskedVault, };

export type MergeLookInput = { vaultPath: AskedVault, from: MergeFrom, };

/**
 * Files are named from the top of the repository, a secret's too, and no text of any is here.
 */
export type MergeLooked = {
/**
 * The press gives back this and `commit`, and is refused once either is another one.
 */
here: Here, commit: string,
/**
 * The commits of the branch that the checked-out one lacks. `null` where Git took too long.
 */
commits: Count | null, brings: MergeBrings,
/**
 * Why the press would change nothing now. `null`: Git would merge.
 */
against: BranchRefusal | null, };

export type MergeStopped = { "kind": "conflicts", files: Array<string>, } | { "kind": "no-commit", said: Array<string>, } | { "kind": "by-person" };

export type MergeToUndo = {
/**
 * As the act that takes it back is asked.
 */
branch: string, before: string, commit: string,
/**
 * Why there is no way back now. `null`: there is one.
 */
against: BranchRefusal | null, };

export type MergeUndoInput = { vaultPath: AskedVault,
/**
 * The branch that was merged into.
 */
branch: string,
/**
 * Where the merge found it, and where it left it.
 */
before: string, commit: string, };

export type MergeUndone = { "kind": "undone", here: Here,
/**
 * Files of the merge that Git could not put back or take away, as in a folder it may not change.
 * They have its text still. `null` where the files could not be looked at.
 */
notWritten: Array<string> | null, } | { "kind": "only-files", here: Here,
/**
 * As in `undone`.
 */
notWritten: Array<string> | null, } | { "kind": "refused", why: BranchRefusal, };

export type MergeWay = "forward" | "merge";

export type NotBack = { name: string, because: NotRestored, };

export type NotDeleted = { "kind": "moved" } | { "kind": "open-in", folder: string, } | { "kind": "not-merged" } | { "kind": "reserved" } | { "kind": "locked" } | { "kind": "gone" };

/**
 * Why nobody can say what a merge would do.
 */
export type NotForeseen = { "kind": "setting", setting: string, } | { "kind": "git-too-old" } | { "kind": "too-long" } | { "kind": "not-fetched", files: Array<string>, } | { "kind": "only-forward" } | { "kind": "unrelated" } | { "kind": "no-commit" };

export type NotRestored = "name-taken" | "commit-gone";

export type NotStashable = "hidden-edit" | "only-announced" | "in-place-of-committed";

/**
 * What kept a switch from happening once the stash was made.
 */
export type NotSwitched = { "kind": "locked", file: string, } | { "kind": "in-way", files: Array<string>, } | { "kind": "being-written", files: Array<string>, } | { "kind": "unwritable", files: Array<string>, } | { "kind": "disk-full" } | { "kind": "moved" } | { "kind": "not-known" };

export type SetAsideFoundInput = { vaultPath: AskedVault, };

export type StashDropInput = { vaultPath: AskedVault,
/**
 * The full hash of its commit.
 */
stash: string, };

export type StashDropped = { "kind": "dropped", stash: string, } | { "kind": "refused", why: BranchRefusal, };

export type StashKept = "staging-not-restored" | "not-dropped";

export type StashMade = { "kind": "made",
/**
 * Its commit.
 */
stash: string,
/**
 * What is uncommitted in the folder all the same, as another program wrote it meanwhile, and a file
 * that could not be proved to be back, by where it lies now.
 */
left: Array<string>, } | { "kind": "unclear", stash: string, } | { "kind": "refused", why: BranchRefusal, };

export type StashMakeInput = { vaultPath: AskedVault,
/**
 * The name of the stash; `null` for the one Git gives it, after its branch and commit.
 */
message?: string | null, };

export type StashRestoreInput = { vaultPath: AskedVault,
/**
 * The full hash of its commit.
 */
stash: string, };

export type StashRestored = { "kind": "restored", stash: string, } | { "kind": "refused", why: BranchRefusal, };

export type StashReturnInput = { vaultPath: AskedVault,
/**
 * The full hash of its commit.
 */
stash: string, };

export type StashReturned = { "kind": "returned",
/**
 * Why the stash is still on the list; `null` once it is off, with all of it staged as it was.
 */
kept: StashKept | null,
/**
 * Files that may have other bytes than were put aside, as other line ends: the rules for them
 * are others here. `null` where nobody can tell, as with a Git before 2.40. It sees changed
 * attributes and no changed settings: with `core.autocrlf` or `core.eol` set in between, a file
 * may have other bytes and not be named. An empty list is no proof that all is as it was.
 */
rewritten: Array<string> | null, } | { "kind": "refused", why: BranchRefusal, };

export type SwitchTo = { "kind": "local", branch: string, } | { "kind": "remote", remote: string, branch: string, };

/**
 * A text of the person's that is not at its place.
 */
export type TextAside = {
/**
 * Its file, from the top of the repository. Empty also where the list of names was lost.
 */
name: string,
/**
 * The file that holds it, in full.
 */
heldBy: string,
/**
 * `held_by` holds no text: it is Atlas's note of where an earlier Pull or merge left edits, and it is
 * cut short, cannot be read, or names a commit that is gone. `name` is empty.
 */
isNote: boolean, };

export type UnfinishedAct = "merge" | "cherry-pick" | "revert" | "rebase" | "patches" | "bisect";
