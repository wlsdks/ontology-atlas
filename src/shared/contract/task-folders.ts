// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** Whether the branch of one task may be deleted, and how many commits only it has. */
    task_branch_facts: { kind: 'fetch'; input: TaskBranchFactsInput; output: TaskBranchFactsOutput; code: 'task-folder-branch-elsewhere' | 'task-folder-cut-off' | 'task-folder-git-stopped' | 'task-folder-holds-others' | 'task-folder-in-use' | 'task-folder-not-granted' | 'task-folder-not-saved' | 'task-folder-not-there' | 'task-folder-stays' | 'task-folder-went-on' };
    /** What clearing the folder of one task away would hold and what would go, or why it stays. */
    task_folder_facts: { kind: 'fetch'; input: TaskFolderFactsInput; output: TaskFolderFactsOutput; code: 'task-folder-branch-elsewhere' | 'task-folder-cut-off' | 'task-folder-git-stopped' | 'task-folder-holds-others' | 'task-folder-in-use' | 'task-folder-not-granted' | 'task-folder-not-saved' | 'task-folder-not-there' | 'task-folder-stays' | 'task-folder-went-on' };
    /** Shows the folder of one task in Finder or the file manager. */
    task_folder_show: { kind: 'cue'; input: TaskFolderShowInput; output: null; code: 'task-folder-branch-elsewhere' | 'task-folder-cut-off' | 'task-folder-git-stopped' | 'task-folder-holds-others' | 'task-folder-in-use' | 'task-folder-not-granted' | 'task-folder-not-saved' | 'task-folder-not-there' | 'task-folder-stays' | 'task-folder-went-on' };
  }
  interface Acts {
    /** Makes the folder of one task again where it was, with the files that were held. */
    task_folder_bring_back: { kind: 'act'; input: TaskFolderBringBackInput; shown: null; did: TaskFolderBroughtBack; code: 'task-folder-branch-elsewhere' | 'task-folder-cut-off' | 'task-folder-git-stopped' | 'task-folder-holds-others' | 'task-folder-in-use' | 'task-folder-not-granted' | 'task-folder-not-saved' | 'task-folder-not-there' | 'task-folder-stays' | 'task-folder-went-on' };
    /** Deletes what is left of one task whose folder was cleared away: the files that were held, its branch where that was asked, and its line on the list. */
    task_folder_let_go: { kind: 'act'; input: TaskFolderLetGoInput; shown: null; did: TaskFolderLetGone; code: 'task-folder-branch-elsewhere' | 'task-folder-cut-off' | 'task-folder-git-stopped' | 'task-folder-holds-others' | 'task-folder-in-use' | 'task-folder-not-granted' | 'task-folder-not-saved' | 'task-folder-not-there' | 'task-folder-stays' | 'task-folder-went-on' };
    /** Clears the folder of one task away, with what is uncommitted held in Git until it is brought back. */
    task_folder_tidy: { kind: 'act'; input: TaskFolderTidyInput; shown: TaskFolderTidyShown; did: TaskFolderTidied; code: 'task-folder-branch-elsewhere' | 'task-folder-cut-off' | 'task-folder-git-stopped' | 'task-folder-holds-others' | 'task-folder-in-use' | 'task-folder-not-granted' | 'task-folder-not-saved' | 'task-folder-not-there' | 'task-folder-stays' | 'task-folder-went-on' };
  }
}

export type BranchGoes = { "kind": "goes",
/**
 * Its newest commit, which the press gives back.
 */
tip: string, onlyHere: number,
/**
 * Atlas made it for the task. Else it is the person's own, or that is not known.
 */
isMadeHere: boolean, } | { "kind": "stays" } | { "kind": "open", folder: string, } | { "kind": "gone" };

export type CountedFiles = { files: number, named: NamedPaths, };

/**
 * Some paths by name, and how many more there are.
 */
export type NamedPaths = { paths: Array<string>, more: number, };

export type TaskBranchFactsInput = { task: string, };

export type TaskBranchFactsOutput = { branch: BranchGoes,
/**
 * Commits of a folder that was cleared away which no branch and no tag has: they are held for the task alone.
 */
heldOnly: number, };

export type TaskFolderBringBackInput = { task: string, };

export type TaskFolderBroughtBack = { "kind": "whole" } | { "kind": "files-held", files: number, };

export type TaskFolderFactsInput = { task: string, };

/**
 * Of a folder that stands, also while an agent or a terminal of the task is open in it. One that was cleared away is told by its task.
 */
export type TaskFolderFactsOutput = {
/**
 * Changed and new files. Null where Git could not hold them, or did not say.
 */
uncommitted: CountedFiles | null, goes: WhatGoes, };

export type TaskFolderLetGoInput = { task: string,
/**
 * The newest commit of the branch as the person was told of it, only to be compared: one that went on
 * is refused. `None` keeps the branch, as one stays that work is merged into or that is open.
 */
branchTip?: string | null, };

export type TaskFolderLetGone = "whole" | "still-listed";

export type TaskFolderShowInput = {
/**
 * The folder is found by it, and no path is taken from the page.
 */
task: string, };

export type TaskFolderTidied = { "kind": "whole" } | { "kind": "left-on-disk", folder: string, };

export type TaskFolderTidyInput = { task: string, };

/**
 * What a person is shown before the press.
 */
export type TaskFolderTidyShown = {
/**
 * Changed, new and ignored files that will be held.
 */
files: number, };

export type WhatGoes = { "kind": "folder", ignored: CountedFiles, } | { "kind": "nothing", why: WhyItStays, };

/**
 * Why the folder is not cleared away: in it is something that would not come back.
 */
export type WhyItStays = { "kind": "agent" } | { "kind": "program" } | { "kind": "terminal" } | { "kind": "locked" } | { "kind": "unfinished" } | { "kind": "holds-worktree", named: NamedPaths, } | { "kind": "submodule" } | { "kind": "secret", named: NamedPaths, } | { "kind": "too-much", named: NamedPaths, } | { "kind": "cannot-hold", named: NamedPaths, } | { "kind": "being-written", named: NamedPaths, } | { "kind": "no-branch" } | { "kind": "opened" } | { "kind": "untold" };
