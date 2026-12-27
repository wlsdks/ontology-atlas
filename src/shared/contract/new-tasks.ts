// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** What the new tasks of a repository start with, and what they can start with. */
    new_task_settings: { kind: 'fetch'; input: NewTaskSettingsInput; output: NewTaskSettingsOutput; code: never };
    /** Which of the repositories that are named hold a setting of their own for new tasks. */
    new_task_settings_projects: { kind: 'fetch'; input: NewTaskSettingsProjectsInput; output: NewTaskSettingsProjectsOutput; code: never };
  }
  interface Acts {
    /** Keeps one setting for the new tasks of a repository, or puts it back. */
    new_task_setting_keep: { kind: 'act'; input: NewTaskSettingKeepInput; shown: null; did: NewTaskSettingKept; code: 'new-task-setting-branch-gone' | 'new-task-setting-file-unread' | 'new-task-setting-no-project' | 'new-task-setting-no-such-choice' | 'new-task-setting-not-saved' | 'new-task-setting-place-unusable' | 'new-task-setting-prefix-refused' };
    /** Moves a damaged file with the settings of new tasks aside, so that they can be kept again. */
    new_task_settings_start_over: { kind: 'act'; input: NewTaskSettingsStartOverInput; shown: null; did: NewTaskSettingsStartedOver; code: 'new-task-settings-start-over-file-unread' | 'new-task-settings-start-over-not-saved' };
  }
}

export type BranchToStartFrom = {
/**
 * Its full name, which tells a branch here from one of a remote.
 */
reference: string,
/**
 * As a person reads it: `develop`, `origin/develop`.
 */
name: string, isRemote: boolean, };

/**
 * Where the folder of one task goes.
 */
export type ChosenPlace = { "kind": "beside", } | { "kind": "picked", id: string, };

/**
 * Where one task starts.
 */
export type ChosenStart = { "kind": "automatic", } | { "kind": "branch", reference: string, };

export type KeptBranch = { branch: BranchToStartFrom,
/**
 * Without it a task starts from `automatic`.
 */
isThere: boolean, };

export type KeptFolder = { folder: string, stands: PlaceStands, };

export type KeptPlace = { kept: KeptFolder | null,
/**
 * Atlas's own. `None` where it would lie inside another repository.
 */
beside: string | null, };

export type KeptStart = { kept: KeptBranch | null,
/**
 * The branch Atlas starts from by itself. `None` in a repository without a commit.
 */
automatic: string | null,
/**
 * What can be kept, the newest commit first, 1,000 at most.
 */
branches: Array<BranchToStartFrom>, };

/**
 * What the new tasks of one project start with.
 */
export type NewTaskChoices = { file: SettingsFile,
/**
 * The settings of this project that are damaged alone. Each counts as not kept until it is kept or put
 * back, which replaces it and nothing else.
 */
unreadable: Array<SettingName>, startingPoint: KeptStart, prefix: string | null, place: KeptPlace, };

/**
 * One setting of a project to keep, or to put back to Atlas's own way.
 */
export type NewTaskSetting = { "kind": "starting-point", to: ChosenStart, } | { "kind": "prefix", to?: string | null, } | { "kind": "place", to: ChosenPlace, } | { "kind": "undo", id: string, };

export type NewTaskSettingKeepInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string, setting: NewTaskSetting, };

export type NewTaskSettingKept = {
/**
 * Pressed as the setting `undo`, it brings back what stood before.
 */
undo: SettingUndo, };

export type NewTaskSettingsInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string, };

export type NewTaskSettingsOutput = { "kind": "read", settings: NewTaskChoices, } | { "kind": "unread", why: NoNewTasks, };

export type NewTaskSettingsProjectsInput = { repositoryPaths: Array<string>, };

export type NewTaskSettingsProjectsOutput = {
/**
 * Those of the asked that hold a value of their own, a damaged one included, as they were asked.
 * Empty where the whole file is damaged.
 */
repositoryPaths: Array<string>, };

export type NewTaskSettingsStartOverInput = Record<symbol, never>;

export type NewTaskSettingsStartedOver = {
/**
 * The damaged file lies beside its place now. `false`: it was not damaged, and stays as it is.
 */
isSetAside: boolean, };

export type NoNewTasks = "not-supported-here" | "not-granted" | "no-repository";

export type PlaceStands = "usable" | "gone" | "inside-another";

export type SettingName = "starting-point" | "prefix" | "place";

/**
 * Takes the change back, once or more, until Atlas is closed.
 */
export type SettingUndo = string;

/**
 * How the file with the settings was found. While it is not `Read`, new tasks start Atlas's own way.
 */
export type SettingsFile = "read" | "damaged" | "written-by-newer-atlas" | "unreadable";
