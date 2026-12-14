/**
 * The shapes of Harness › Checks drawn as a path: five stages from an agent's edit to after a merge,
 * built only from files the scan already read. Data, never copy: the view turns ids into words.
 */

export type PathStageId = 'edit' | 'commit' | 'push' | 'pullRequest' | 'merged';
export type PathZone = 'local' | 'ci';

/** What the files say about a CI job against the checks this computer runs first. */
export type PathMarkId = 'ciOnly' | 'partlyLocal' | 'local' | 'cantTell';
/** A mark's drawn shape; marks differ by shape, never by colour alone. */
export type PathMarkShape = 'filled' | 'half' | 'ring' | 'dashed';

export type HostSystem = 'macos' | 'windows' | 'linux' | 'unknown';

/** A check named by the fixed tool table. */
export type CheckToolId =
  | 'typeCheck'
  | 'lint'
  | 'unitTests'
  | 'nodeTests'
  | 'browserTests'
  | 'rustTests'
  | 'rustLint'
  | 'rustFormat'
  | 'dependencyAudit'
  | 'appBuild';

/** One agent hook's command, named by the hook that runs it (for example its event). */
export interface AgentHookCommand {
  hook: string;
  command: string;
}

/** The builder's own narrow input, so it never waits for the scan's report shape. */
export interface ChecksPathInput {
  /** Git hook file name (`pre-push`) or path (`.githooks/pre-push`) to its text. */
  gitHookTexts: ReadonlyMap<string, string>;
  /** Workflow path (`.github/workflows/checks.yml`) to its text. */
  workflowTexts: ReadonlyMap<string, string>;
  /** `package.json` check script name to its command. */
  checkScriptCommands: ReadonlyMap<string, string>;
  agentHookCommands: readonly AgentHookCommand[];
  /** `.github/check-programs.yml`, when the repository has one. */
  checkProgramsFile: { path: string; text: string } | null;
  host: HostSystem;
  /** Edit's count: the hooks the tab filter leaves, counted by the existing hook list. */
  editCount: number;
}

/**
 * One command as a hook or workflow writes it, and what Atlas can tell from it.
 * `kind` is its shape: a check (a tool in the fixed table or a check script), a script Atlas does not
 * read (a repository file, a package script, a Makefile target, a local action), or other (a build
 * step, an inline program). `declared` overrides what it checks when the programs file names it.
 */
export interface CommandFact {
  /** As written, with continuations joined and spacing collapsed. */
  written: string;
  /** Tokens after quotes are removed and `pnpm exec` / `npx` are stripped. */
  tokens: readonly string[];
  kind: 'check' | 'script' | 'other';
  tool: CheckToolId | null;
  /** The tool as a command name (`cargo test`), for the other-arguments note. */
  toolCommand: string | null;
  /** The `package.json` check script it runs. */
  checkScript: string | null;
  /** What Atlas does not read: a path, `make <target>`, a package script or `uses <action>`. */
  script: string | null;
  /** Check ids the programs file lists for it; `[]` runs no check; null when the file is silent. */
  declared: readonly string[] | null;
  /** A short name for a row: the script's file name, the check script, or the tool command. */
  name: string;
  /**
   * How many `tokens` name what runs (`npm run lint` is 3, `node scripts/a.mjs` 2); the rest are its
   * arguments. A tool or another program counts every word.
   */
  programLength: number;
  /** A build (`cargo build`, a `build` package script): it compiles and checks nothing by its shape. */
  builds: boolean;
}

export interface CheckRef {
  identity: string;
  /** A tool command, a check script, a declared check's name, or a script. */
  label: string;
  tool: CheckToolId | null;
}

export interface LocalCheckRef extends CheckRef {
  /** The hook that runs it before CI (`pre-push`, `PostToolUse`). */
  where: string;
}

export interface JobVerdict {
  mark: PathMarkId;
  /** `runs-on` names on another system than this computer. */
  otherSystems: readonly string[];
  /** Checks no Edit, Commit or Push stage runs. */
  ciOnlyChecks: readonly CheckRef[];
  /** Checks a local stage runs too. */
  localChecks: readonly LocalCheckRef[];
  /** Scripts Atlas does not read that nothing local runs. */
  unreadScripts: readonly string[];
  /** Tool commands that run before CI only with other arguments; noted, never matched. */
  sameToolOtherArgs: readonly string[];
}

/** When a workflow, or a job of it, runs in one stage. */
export interface WhenFact {
  /** GitHub event names as written (`pull_request`, `merge_group`, `push`, `release`). */
  events: readonly string[];
  /** Path filters of those events; empty when any change starts it. */
  paths: readonly string[];
  pathsIgnore: readonly string[];
  /** Branch filters of a `push` placed On main. */
  branches: readonly string[];
  /** Tag filters of a `push` placed with releases. */
  tags: readonly string[];
  /** A `workflow_dispatch` beside other triggers: "or by hand". */
  byHand: boolean;
}

export interface GitHookRow {
  kind: 'hook';
  id: string;
  name: string;
  path: string;
  /** The folder Git must use as its hooks folder for this file to run. */
  folder: string;
  commands: readonly CommandFact[];
}

export interface CommandRow {
  kind: 'command';
  id: string;
  hook: string;
  hookPath: string;
  command: CommandFact;
}

export interface JobRow {
  kind: 'job';
  id: string;
  jobId: string;
  name: string;
  workflowPath: string;
  workflowFile: string;
  workflowName: string;
  runsOn: readonly string[];
  when: WhenFact;
  /** A job `if:` other than event names, quoted; it runs only when this holds. */
  condition: string | null;
  commands: readonly CommandFact[];
  verdict: JobVerdict;
}

export interface WorkflowJobFact {
  id: string;
  name: string;
  commands: readonly CommandFact[];
}

export interface WorkflowRow {
  kind: 'workflow';
  id: string;
  path: string;
  file: string;
  name: string;
  /** False when its YAML could not be read; nothing else about it is known. */
  readable: boolean;
  when: WhenFact | null;
  jobs: readonly WorkflowJobFact[];
}

export type PathRow = GitHookRow | CommandRow | JobRow | WorkflowRow;
export type PathRowKind = PathRow['kind'];

export interface PathGroup {
  id: string;
  /** The Pull request groups' mark. */
  mark: PathMarkId | null;
  rows: readonly PathRow[];
}

export interface PathStage {
  id: PathStageId;
  zone: PathZone;
  /** The number on the path, in the stage's count unit. */
  count: number;
  /** Pull request's second line: jobs only CI runs. */
  onlyCiCount: number | null;
  /** Non-empty groups in their defined order; Edit's rows come from the hook list. */
  groups: readonly PathGroup[];
  /** Nothing runs here: drawn hollow. */
  empty: boolean;
}

export type CheckProgramsSummary =
  | { state: 'absent' }
  | { state: 'unreadable'; path: string }
  | { state: 'read'; path: string };

export interface ChecksPath {
  stages: readonly PathStage[];
  initialStage: PathStageId;
  /** False when the repository has no workflow files. */
  hasCi: boolean;
  programs: CheckProgramsSummary;
  /** Declared check ids to their names from the programs file; empty when it is absent or unreadable. */
  checkNames: ReadonlyMap<string, string>;
}
