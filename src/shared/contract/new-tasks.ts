// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** The agents a new task can have in place of Claude Code, and which are on this computer. */
    new_task_agents: { kind: 'fetch'; input: NewTaskAgentsInput; output: NewTaskAgentsOutput; code: never };
    /** What the new tasks of a repository start with, and what they can start with. */
    new_task_settings: { kind: 'fetch'; input: NewTaskSettingsInput; output: NewTaskSettingsOutput; code: never };
    /** Which of the repositories that are named hold a setting of their own for new tasks. */
    new_task_settings_projects: { kind: 'fetch'; input: NewTaskSettingsProjectsInput; output: NewTaskSettingsProjectsOutput; code: never };
    /** The versions of a project's rules that are saved, and whether its folder is as one of them. */
    rule_versions: { kind: 'fetch'; input: RuleVersionsInput; output: RuleVersionsOutput; code: never };
  }
  interface Acts {
    /** Keeps one setting for the new tasks of a repository, or puts it back. */
    new_task_setting_keep: { kind: 'act'; input: NewTaskSettingKeepInput; shown: null; did: NewTaskSettingKept; code: 'new-task-setting-branch-gone' | 'new-task-setting-file-unread' | 'new-task-setting-no-project' | 'new-task-setting-no-such-choice' | 'new-task-setting-not-saved' | 'new-task-setting-place-unusable' | 'new-task-setting-prefix-refused' };
    /** Moves a damaged file with the settings of new tasks aside, so that they can be kept again. */
    new_task_settings_start_over: { kind: 'act'; input: NewTaskSettingsStartOverInput; shown: null; did: NewTaskSettingsStartedOver; code: 'new-task-settings-start-over-file-unread' | 'new-task-settings-start-over-not-saved' };
    /** Deletes a saved version of a project's rules that no model and no task uses. */
    rule_version_delete: { kind: 'act'; input: RuleVersionDeleteInput; shown: null; did: RuleVersionDeleted; code: 'rule-version-delete-file-unread' | 'rule-version-delete-in-use' | 'rule-version-delete-no-project' | 'rule-version-delete-no-such-version' | 'rule-version-delete-not-saved' };
    /** Saves the rules that stand in a project's folder as its next version. */
    rule_version_save: { kind: 'act'; input: RuleVersionSaveInput; shown: null; did: RuleVersionSaved; code: 'rule-version-save-file-unread' | 'rule-version-save-no-project' | 'rule-version-save-not-readable' | 'rule-version-save-not-saved' | 'rule-version-save-nothing-to-save' };
    /** Says which version of a project's rules the next tasks of a model read, or that it stays. */
    rule_version_use: { kind: 'act'; input: RuleVersionUseInput; shown: null; did: RuleVersionUsed; code: 'rule-version-use-file-unread' | 'rule-version-use-no-project' | 'rule-version-use-no-such-model' | 'rule-version-use-no-such-version' | 'rule-version-use-not-saved' };
  }
}

/**
 * An agent a task can have in place of Claude Code.
 */
export type AgentOfATask = {
/**
 * What a start names it by.
 */
id: TaskAgentId, name: string,
/**
 * It says by itself as it ends and asks. Else the person looks.
 */
tellsByItself: boolean,
/**
 * As far as the usual folders tell. The person's shell has the last word at a start.
 */
isHere: boolean,
/**
 * Its maker's own command that puts it on this computer.
 */
install: string, installPage: string, };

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

export type FolderRules = { "kind": "nothing", } | { "kind": "new", } | { "kind": "same-as", number: number, } | { "kind": "not-readable", file: string, line: number | null, why: WhyRulesNotRead, };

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
 * A duration or an age in milliseconds; its field ends in `Ms`.
 */
export type Millis = number;

export type NewTaskAgentsInput = Record<symbol, never>;

export type NewTaskAgentsOutput = { agents: Array<AgentOfATask>, };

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

export type RuleVersionDeleteInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string, number: number, };

export type RuleVersionDeleted = Record<symbol, never>;

export type RuleVersionSaveInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string, };

export type RuleVersionSaved = {
/**
 * An earlier one where that says the same.
 */
number: number, };

export type RuleVersionUseInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string, model: string, usual: UsualRules, };

export type RuleVersionUsed = Record<symbol, never>;

export type RuleVersionsInput = {
/**
 * Any folder of the repository the person opened. Its own rules are compared with what is saved.
 */
repositoryPath: string, };

export type RuleVersionsOutput = { "kind": "read", rules: SavedRules, } | { "kind": "no-project", } | { "kind": "unread", why: RulesListUnread, };

/**
 * Why the list of saved versions says nothing.
 */
export type RulesListUnread = "damaged" | "written-by-newer-atlas" | "unreadable";

/**
 * The versions of one project, and how its folder stands beside them.
 */
export type SavedRules = {
/**
 * Newest first.
 */
versions: Array<SavedRulesVersion>,
/**
 * The number the next one gets.
 */
next: number, folder: FolderRules,
/**
 * Whether a task can be started with one on this system.
 */
canBeUsedHere: boolean, };

export type SavedRulesVersion = { number: number, savedAtMs: Millis, canBeRead: boolean,
/**
 * The models whose next tasks start with it.
 */
usualOf: Array<string>,
/**
 * The models of which the person said whether they take it from now on.
 */
answeredFor: Array<string>,
/**
 * A task on the list that has it, by its name. It cannot be deleted meanwhile.
 */
inUseBy: string | null, };

export type SettingName = "starting-point" | "prefix" | "place";

/**
 * Takes the change back, once or more, until Atlas is closed.
 */
export type SettingUndo = string;

/**
 * How the file with the settings was found. While it is not `Read`, new tasks start Atlas's own way.
 */
export type SettingsFile = "read" | "damaged" | "written-by-newer-atlas" | "unreadable";

export type TaskAgentId = string;

/**
 * What `model` reads from now on.
 */
export type UsualRules = { "kind": "folder", } | { "kind": "version", number: number, } | { "kind": "not-this-one", number: number, };

export type WhyRulesNotRead = "leads-outside" | "names-a-secret" | "too-large" | "unreadable";
