// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p git-history --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** The rows that a twig or the checked-out branch's line opens to, newest first and at most 200 at a time. */
    branch_line: { kind: 'fetch'; input: BranchLineInput; output: BranchLineRead; code: never };
    /** The branches of the open folder's repository as twigs beside two lines, the default branch's and the checked-out one's, with the commits those show. */
    branch_tree: { kind: 'fetch'; input: BranchTreeInput; output: BranchTreeRead; code: never };
    /** Which branches the default branch has as other commits, as a squash merge leaves them. */
    branches_landed: { kind: 'fetch'; input: BranchesLandedInput; output: BranchesLandedRead; code: never };
    /** The branches a new worktree can start on, with what else the repository of a code folder names. */
    code_folder_refs: { kind: 'fetch'; input: CodeFolderRefsInput; output: RepositoryRefsRead; code: never };
    /** How many commits each local branch holds that the default branch does not. */
    commits_past_default: { kind: 'fetch'; input: CommitsPastDefaultInput; output: CommitsPastDefaultRead; code: never };
    /** Where a ref left the default branch, and how far the two are apart since. */
    fork_of_ref: { kind: 'fetch'; input: ForkOfRefInput; output: ForkOfRefRead; code: never };
    /** Whether one deployment that the last answer named has arrived: one request, only on a press. */
    git_github_deployment: { kind: 'fetch'; input: GitGithubDeploymentInput; output: GitGithubDeploymentRead; code: never };
    /** Which commit each environment on GitHub was sent last: one request, only on a press. */
    git_github_deployments: { kind: 'fetch'; input: GitGithubDeploymentsInput; output: GitGithubDeploymentsRead; code: never };
    /** Asks GitHub the one thing that is due, where a person switched that on for the repository; else nothing. */
    git_github_follow: { kind: 'fetch'; input: GitGithubFollowInput; output: GitGithubFollowRead; code: never };
    /** Where the open folder's origin is, the last commits of its default branch and what GitHub answered last; asks GitHub nothing. */
    git_github_place: { kind: 'fetch'; input: GitGithubPlaceInput; output: GitGithubPlaceRead; code: never };
    /** The jobs of one run that the last answer named: at most one request, only on a press. */
    git_github_run: { kind: 'fetch'; input: GitGithubRunInput; output: GitGithubRunRead; code: never };
    /** Which commits passed CI, from the newest 100 runs on GitHub: one request, only on a press. */
    git_github_runs: { kind: 'fetch'; input: GitGithubRunsInput; output: GitGithubRunsRead; code: never };
    /** The newest finished work that changed code in the repository a map stands for, with each code file it changed. */
    last_work: { kind: 'fetch'; input: LastWorkInput; output: LastWorkRead; code: never };
    /** The commits that a merge brought onto the branch, newest first, 200 at a time and without the merges among them. */
    merged_commits: { kind: 'fetch'; input: MergedCommitsInput; output: MergedCommitsRead; code: never };
    /** Where the list of changes merged since the person last looked starts, and when the remote was last asked. */
    merged_since: { kind: 'fetch'; input: MergedSinceInput; output: MergedSinceRead; code: never };
    /** Which folder a cloned or an empty project would get, or why it cannot be made. */
    new_project_look: { kind: 'fetch'; input: NewProjectLookInput; output: NewProjectSeen; code: never };
    /** How far the clone under way is, or why the last one failed. */
    new_project_standing: { kind: 'fetch'; input: NewProjectStandingInput; output: NewProjectNow; code: never };
    /** Ends the clone under way. */
    new_project_stop: { kind: 'cue'; input: NewProjectStopInput; output: null; code: never };
    /** Where the open folder's repository stands, with its branches, remote branches, tags, stashes, worktrees and submodules. */
    repository_refs: { kind: 'fetch'; input: RepositoryRefsInput; output: RepositoryRefsRead; code: never };
  }
  interface Acts {
    /** Switches on or off that Atlas asks GitHub for the checks and deployments of this repository by itself. */
    git_github_follow_set: { kind: 'act'; input: GitGithubFollowSetInput; shown: null; did: null; code: 'github-follow-no-github' | 'github-follow-not-kept' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Clones a repository into a new folder. */
    new_project_clone: { kind: 'act'; input: NewProjectCloneInput; shown: null; did: NewProjectMade; code: 'new-project-bad-name' | 'new-project-git-refused' | 'new-project-inside-repository' | 'new-project-no-git' | 'new-project-no-identity' | 'new-project-no-place' | 'new-project-not-an-address' | 'new-project-not-reached' | 'new-project-not-written' | 'new-project-place-changed' | 'new-project-sign-in-refused' | 'new-project-stopped' | 'new-project-taken' | 'new-project-too-long' };
    /** Makes a new folder with a Git repository and an empty first commit. */
    new_project_make: { kind: 'act'; input: NewProjectMakeInput; shown: null; did: NewProjectMade; code: 'new-project-bad-name' | 'new-project-git-refused' | 'new-project-inside-repository' | 'new-project-no-git' | 'new-project-no-identity' | 'new-project-no-place' | 'new-project-not-an-address' | 'new-project-not-reached' | 'new-project-not-written' | 'new-project-place-changed' | 'new-project-sign-in-refused' | 'new-project-stopped' | 'new-project-taken' | 'new-project-too-long' };
  }
}

export type About = { "kind": "runs" } | { "kind": "jobs", runId: RunId, } | { "kind": "deployments" } | { "kind": "arrival", deploymentId: DeploymentId, };

/**
 * The commits that only one of the two has.
 */
export type Apart = { ahead: Count, behind: Count, };

export type ArrivalState = "success" | "failure" | "pending" | "inactive" | "unrecognized";

/**
 * The vault a caller names. It is opened only once it is granted, which is asked when a read runs and
 * never while the input decodes: decoding runs on the main thread, where a folder on a drive that
 * does not answer would freeze the window.
 */
export type AskedVault = string;

/**
 * What a line has below the rows that are shown.
 */
export type Below = {
/**
 * 0 where nothing is left to open. A merge that brought nothing new has no row, so this is no
 * number of commits.
 */
rows: Count,
/**
 * Every commit below, merges too, those without a row and those that a merge there brought. `null`
 * where the history was not read so far.
 */
commits: Count | null, };

/**
 * A branch by the commit of its newest run.
 */
export type BranchChecks = { name: string,
/**
 * Of a fork; `null` for a branch of this repository.
 */
owner: string | null, state: CheckState, githubWord: string | null, hash: string, shortHash: string, title: string | null, onThisComputer: boolean,
/**
 * The commits of the local branch of that name that the checked commit lacks. `null` where there is
 * no such branch, where the commit is not on this computer and for a fork.
 */
newerHere: Count | null,
/**
 * The workflows in the state of the row.
 */
workflows: Array<string>,
/**
 * Those that passed beside `workflows`; 0 where the row itself passed.
 */
otherPassed: Count,
/**
 * Every workflow that passed.
 */
passed: Count, startedAt: Moment | null, };

export type BranchInside = {
/**
 * Every branch at this commit.
 */
names: Array<string>, hash: string,
/**
 * The branch that holds it, the first to take it in; `null` for a detached head.
 */
holder: string | null,
/**
 * The commit of that branch that brought it; `null` where its own line goes through it.
 */
by: string | null, };

export type BranchLineInput = { vaultPath: AskedVault,
/**
 * The newest commit of a twig or of my line, as `branch_tree` told it last.
 */
hash: string,
/**
 * The rows already shown.
 */
skip: number,
/**
 * How many more; never more than 200 come.
 */
take: number, };

export type BranchLineRead = { "kind": "read", commits: Array<GitPastCommit>, below: Below, } | { "kind": "moved" } | { "kind": "unread", why: UnreadWork, };

export type BranchTreeInput = { vaultPath: AskedVault, };

export type BranchTreeRead = { "kind": "read", tree: DrawnTree, } | { "kind": "unread", why: UnreadWork, };

export type BranchTwig = {
/**
 * Every branch at this commit.
 */
names: Array<string>, hash: string,
/**
 * The newest commit made on it that is no merge; of a branch of merges alone, its newest row.
 */
shows: string,
/**
 * Every commit that it holds and neither line does, merges too. `null` where the history was not
 * read so far: the page draws no number then.
 */
commits: Count | null,
/**
 * How many rows it opens to, the one of `shows` among them, which `branch_line` gives. A merge that
 * brought nothing new has none, so this is no number of commits.
 */
rows: Count, };

export type BranchesLandedInput = { vaultPath: AskedVault,
/**
 * The newest commits of branches that `commits_past_default` counted as not merged.
 */
tips: Array<string>, };

export type BranchesLandedRead = { "kind": "read",
/**
 * `null` in a repository without a default branch.
 */
landed: LandedTips | null, } | { "kind": "unread", why: UnreadWork, };

export type BroughtBy = { hash: string, subject: string,
/**
 * How many commits it brought, merges aside.
 */
brought: Count, };

/**
 * A size in bytes; its field ends in `Bytes`.
 */
export type ByteSize = number;

/**
 * Why no project can be made of what was typed.
 */
export type CannotMake = "not-an-address" | "bad-name" | "taken" | "inside-repository" | "no-place";

export type ChangedCode = { path: string,
/**
 * `null` for a file Git counts no lines of.
 */
lines: ChangedLines | null, };

export type ChangedLines = { added: number, removed: number, };

/**
 * Of the branches, not of the runs.
 */
export type CheckCounts = { waiting: Count, failed: Count, running: Count, };

export type CheckJob = { name: string, state: CheckState, githubWord: string | null, queuedAt: Moment | null, startedAt: Moment | null, endedAt: Moment | null, url: string | null,
/**
 * How many it has.
 */
steps: number,
/**
 * The one that failed, or the one that runs.
 */
step: JobStep | null, };

export type CheckRun = { id: RunId, workflow: string, state: CheckState,
/**
 * GitHub's own word where the state is `unrecognized`, else `null`.
 */
githubWord: string | null, startedAt: Moment | null,
/**
 * `null` while it has not ended.
 */
endedAt: Moment | null,
/**
 * `null` where the address is none of this repository on github.com.
 */
url: string | null, };

/**
 * Gravest first, so the least of several is what a commit is told by.
 */
export type CheckState = "waiting" | "failed" | "running" | "queued" | "cancelled" | "unrecognized" | "unknown" | "passed" | "skipped";

export type CodeFolderRefsInput = { repositoryPath: string, };

/**
 * The newest run of each workflow for one commit, gravest first.
 */
export type CommitChecks = {
/**
 * That of its gravest run.
 */
state: CheckState, githubWord: string | null, runs: Array<CheckRun>, };

export type CommitTag = { name: string,
/**
 * Of the commit, also where the tag is an object of its own.
 */
hash: string,
/**
 * When the tag was made, where it says so, else when the commit was.
 */
madeAt: Moment | null, };

export type CommitsPastDefaultInput = { vaultPath: AskedVault, };

export type CommitsPastDefaultRead = { "kind": "read",
/**
 * `null` in a repository without a default branch: the one `origin/HEAD` names, else `main`,
 * else `master`.
 */
past: PastDefault | null, } | { "kind": "unread", why: UnreadWork, };

/**
 * How many.
 */
export type Count = number;

/**
 * Where the newest deployment of an environment was sent, which does not say that it arrived.
 */
export type DeployedEnvironment = { id: DeploymentId, name: string, hash: string, sentAt: Moment,
/**
 * The commits of the line after the deployed one, by first parent. `null` unless `on_branch`.
 */
behind: Count | null, onBranch: boolean,
/**
 * Where it is not, whether the branch holds it is not known.
 */
onThisComputer: boolean,
/**
 * `null` until it was asked.
 */
arrival: DeploymentArrival | null, };

export type DeploymentArrival = { askedAt: Moment, state: ArrivalState,
/**
 * When GitHub was told so; `null` where nothing was told yet.
 */
at: Moment | null, };

export type DeploymentId = string;

/**
 * The branches as twigs beside two lines, the trunk and the checked-out branch's.
 */
export type DrawnTree = {
/**
 * `null` before the first commit of the checked-out branch where no default branch is known.
 */
trunk: TreeTrunk | null,
/**
 * `null` before the first commit.
 */
mine: MyLine | null,
/**
 * Those on my line from its newest row down, then those on the trunk, then the rest.
 */
places: Array<TreePlace>,
/**
 * Every branch without a twig but those that `trunk` and `mine` name.
 */
inside: Array<BranchInside>,
/**
 * By hash: the listed rows of the trunk and of my line, what each twig shows, and the merges that
 * brought a branch in.
 */
commits: { [key in string]: GitPastCommit },
/**
 * The branches whose commit this computer lacks.
 */
leftOut: Count, };

export type Fetched = { "kind": "no-remote" } | { "kind": "never-recorded" } | { "kind": "at", at: Moment, };

export type FinishedWork = { sourceRoot: string,
/**
 * The tip of the integration branch, which a patch is asked with.
 */
head: string,
/**
 * The commit the work is compared from; `null` when it began the history.
 */
base: string | null, tip: string, branch: string | null,
/**
 * How many commits the checked-out branch adds; `null` for a work already on the integration
 * branch.
 */
commitsAhead: Count | null,
/**
 * The newest commit's.
 */
subject: string, message: string, committedAt: Moment,
/**
 * The most changed first.
 */
files: Array<ChangedCode>,
/**
 * Code files past the most that are listed.
 */
filesLeftOut: Count,
/**
 * Newer works that changed no code.
 */
passedOver: Count, };

export type ForkOfRefInput = { vaultPath: AskedVault, hash: string, };

export type ForkOfRefRead = { "kind": "read",
/**
 * `null` in a repository without a default branch: the one `origin/HEAD` names, else `main`,
 * else `master`.
 */
fork: RefFork | null, } | { "kind": "unread", why: UnreadWork, };

export type GitGithubDeploymentInput = { vaultPath: AskedVault, deploymentId: string, };

export type GitGithubDeploymentRead = { "kind": "answered", ok: DeploymentArrival, } | { "kind": "failed", why: GithubFailure, };

export type GitGithubDeploymentsInput = { vaultPath: AskedVault, };

export type GitGithubDeploymentsRead = { "kind": "answered", ok: GithubDeployments, } | { "kind": "failed", why: GithubFailure, };

export type GitGithubFollowInput = { vaultPath: AskedVault,
/**
 * How long ago the person last pushed from the page, for the runs of a push start soon after it.
 */
pushedSecondsAgo?: number | null,
/**
 * The runs that are open on the page.
 */
openRuns: Array<string>, };

export type GitGithubFollowRead = { "kind": "off" } | { "kind": "waits", nextAt: Moment, } | { "kind": "unread" } | { "kind": "asked",
/**
 * What was asked about; the answer is known from now on.
 */
about: About, failure: GithubFailure | null, nextAt: Moment, };

export type GitGithubFollowSetInput = { vaultPath: AskedVault, isOn: boolean, };

export type GitGithubPlaceInput = { vaultPath: AskedVault, };

export type GitGithubPlaceRead = { "kind": "read", place: GithubPlace, } | { "kind": "unread" };

export type GitGithubRunInput = { vaultPath: AskedVault, runId: string,
/**
 * Of a run that had not ended when it was asked.
 */
again: boolean, };

export type GitGithubRunRead = { "kind": "answered", ok: GithubRunJobs, } | { "kind": "failed", why: GithubFailure, };

export type GitGithubRunsInput = { vaultPath: AskedVault, };

export type GitGithubRunsRead = { "kind": "answered", ok: GithubRuns, } | { "kind": "failed", why: GithubFailure, };

export type GitPastCommit = { hash: string, shortHash: string, subject: string, author: string, isoTime: string, merge: boolean,
/**
 * How many commits, merges aside, a merge brought onto the branch. `None` for any other commit,
 * and where that is not asked.
 */
brought: Count | null,
/**
 * The merge that brought it, for a commit a search found that was not made on the branch itself.
 */
broughtBy: BroughtBy | null,
/**
 * The title of the pull request, where GitHub's own subject only names its number and branch.
 */
pullRequestTitle: string | null, tags: Array<string>, };

export type GithubDeployments = { askedAt: Moment,
/**
 * The environments past those listed; at least so many where `is_cut`.
 */
more: Count,
/**
 * GitHub has more deployments than it gave, so one that is not listed is no "never deployed".
 */
isCut: boolean,
/**
 * At most three: production first, then the newest deployment first.
 */
environments: Array<DeployedEnvironment>, };

export type GithubFailure = { "kind": "limited", resetsAt: Moment | null, } | { "kind": "not-found" } | { "kind": "unreachable" } | { "kind": "unreadable" } | { "kind": "not-github" };

/**
 * Without a sign-in GitHub counts for the internet address, not for a repository.
 */
export type GithubLimit = { left: Count, resetsAt: Moment | null, };

/**
 * The last commits of origin's default branch by first parent, as of the last fetch.
 */
export type GithubLine = { branch: string,
/**
 * Newest first, at most 36.
 */
commits: Array<LineCommit>, };

export type GithubOrigin = { "kind": "github",
/**
 * `owner/name`.
 */
repository: string, } | { "kind": "unclear", host: string, } | { "kind": "other", host: string, } | { "kind": "none" };

export type GithubPlace = { origin: GithubOrigin,
/**
 * `null` outside a repository, before the first commit and without a default branch: the one
 * `origin/HEAD` names, else `main`, else `master`.
 */
line: GithubLine | null,
/**
 * The last answer since Atlas started.
 */
answer: GithubRuns | null, deployments: GithubDeployments | null,
/**
 * `null` before the first answer and once GitHub counts anew.
 */
limit: GithubLimit | null,
/**
 * A person switched on that Atlas asks by itself while the page shows this repository.
 */
isFollowed: boolean, };

export type GithubRunJobs = { askedAt: Moment, startedAt: Moment | null, endedAt: Moment | null, jobsTotal: Count,
/**
 * At most 100: failed, waiting, running, cancelled, passed, queued, then skipped.
 */
jobs: Array<CheckJob>, };

export type GithubRuns = { askedAt: Moment,
/**
 * What GitHub ran for an older commit is not known. `null` where the answer holds every run.
 */
oldestRunAt: Moment | null,
/**
 * By the whole hash. A commit that is neither here nor in `without_run` is not known: it may be
 * older than the answer reaches, or pushed after it.
 */
commits: { [key in string]: CommitChecks },
/**
 * Commits older than `oldest_run_at` whose later runs passed: an earlier one may have failed, so they
 * are drawn as not known.
 */
partlySeen: Array<string>,
/**
 * Those of the line that GitHub had when it was asked, and ran nothing for.
 */
withoutRun: Array<string>,
/**
 * Gravest first, and newest first among the same. The default branch is left out where
 * it passed, and stands here as `unknown` where that is in doubt.
 */
branches: Array<BranchChecks>, counts: CheckCounts, limit: GithubLimit | null, };

export type HeadPlace = { "kind": "branch", name: string,
/**
 * `null` before the first commit, when `branches` does not hold it.
 */
hash: string | null, } | { "kind": "detached", hash: string, };

export type JobStep = {
/**
 * Its place among the steps, from 1.
 */
number: number, name: string, startedAt: Moment | null, };

export type LandedTip = { tip: string,
/**
 * The commit of the default branch that had all its changes first; `null` where none of the newest has them.
 */
landedAs: string | null, };

export type LandedTips = {
/**
 * The commit of the default branch they were looked for in: on another one, a tip that had not landed may have.
 */
base: string,
/**
 * In the order they were asked. One that Git could not tell, or had no time left for, is left out.
 */
tips: Array<LandedTip>, };

export type LastWorkInput = { vaultPath: AskedVault, };

export type LastWorkRead = { "kind": "found", work: FinishedWork, } | { "kind": "no-code", passedOver: Count, } | { "kind": "unread", why: UnreadWork, };

/**
 * How many of each are past the most that are listed, with the branches and tags whose object this
 * computer lacks.
 */
export type LeftOut = { branches: Count, remotes: Count, tags: Count, stashes: Count, worktrees: Count, submodules: Count, };

export type LineCommit = { hash: string, shortHash: string, title: string, at: Moment, };

export type ListedRefs = { head: HeadPlace,
/**
 * The checked-out one first, then the newest commit first.
 */
branches: Array<LocalBranch>, remotes: Array<RemoteBranches>,
/**
 * Newest first. A tag that names no commit is left out.
 */
tags: Array<CommitTag>,
/**
 * Newest first.
 */
stashes: Array<Stash>,
/**
 * This one first, then as Git lists them. A bare repository is none.
 */
worktrees: Array<ListedWorktree>, submodules: Array<Submodule>, leftOut: LeftOut, };

export type ListedWorktree = {
/**
 * As `git_agents_here` says it; `null` where Git's own records do not admit the folder.
 */
id: WorktreeId | null, path: string, folderName: string,
/**
 * `null` when its head is detached.
 */
branch: string | null,
/**
 * `null` before the first commit.
 */
hash: string | null, isThis: boolean, isMissing: boolean, };

export type LocalBranch = { name: string, hash: string,
/**
 * The first line of its newest commit's message.
 */
subject: string, committedAt: Moment | null, upstream: Upstream | null, isCurrent: boolean,
/**
 * The folder of another worktree that has it checked out.
 */
openIn: string | null,
/**
 * That worktree's id, as `git_agents_here` says it; `null` where Git's own records do not admit it.
 */
openInWorktreeId: WorktreeId | null, };

export type LookStart = { "kind": "first" } | { "kind": "kept", at: Moment, snapshot: string, base: string, } | { "kind": "gone", at: Moment, } | { "kind": "cut", at: Moment, };

export type MergedCommitsInput = { vaultPath: AskedVault, merge: string, skip: number, };

export type MergedCommitsRead = { "kind": "read", commits: Array<GitPastCommit>,
/**
 * Whether there is another page.
 */
more: boolean, } | { "kind": "unread", why: UnreadWork, };

export type MergedSinceInput = { vaultPath: AskedVault,
/**
 * The project whose bound code is read; empty for the repository around the folder.
 */
projectSlug: string, which: WhichLook, };

export type MergedSinceLook = { sourceRoot: string,
/**
 * Whether the repository around the open folder is this one; `false` where that cannot be told.
 */
isOfOpenRepository: boolean,
/**
 * The integration branch, else the one checked out; `null` where a commit is checked out alone.
 */
branch: string | null,
/**
 * Names the bookmark of this repository's branch, to be sent back with the commit seen.
 */
line: string, tip: string, start: LookStart, hasBefore: boolean, fetched: Fetched, };

export type MergedSinceRead = { "kind": "read", since: MergedSinceLook, } | { "kind": "unread", why: UnreadWork, };

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;

export type MyLine = {
/**
 * `null` when no branch is checked out.
 */
checkedOut: string | null, hash: string,
/**
 * The local branches at that commit.
 */
names: Array<string>,
/**
 * The rows that stand without a press: five, up to eight where twigs hang lower. Empty where the
 * trunk holds them all.
 */
rows: Array<string>,
/**
 * Every commit it holds that the trunk does not, merges too, as `git rev-list --count` tells it.
 * `null` where the history was not read so far: the page draws no number then.
 */
commits: Count | null,
/**
 * What stands below `rows`, which `branch_line` gives.
 */
below: Below,
/**
 * The commit of the trunk where its line ends: the newest it holds, or the one that brought it in.
 * `null` where the two share none.
 */
meets: string | null, };

export type NewProjectCloneInput = { address: string,
/**
 * As the look told it.
 */
folder: string, };

export type NewProjectLookInput = { wanted?: NewProjectWanted | null, };

/**
 * The project that is there now, which Atlas may read.
 */
export type NewProjectMade = { folder: string, };

export type NewProjectMakeInput = { name: string,
/**
 * As the look told it.
 */
folder: string, };

export type NewProjectNow = {
/**
 * What a clone under way has downloaded; null while none runs.
 */
receivedBytes: ByteSize | null,
/**
 * What Git said of the last one that failed, without its address.
 */
said: string | null,
/**
 * The folder the last one that failed could not clear.
 */
left: string | null, };

/**
 * Where a project would be made of what is typed now.
 */
export type NewProjectSeen = {
/**
 * The folder that would hold it; null until the person shows one.
 */
place: string | null,
/**
 * Its own folder; null where it cannot be made.
 */
folder: string | null,
/**
 * The computer it is downloaded from.
 */
host: string | null, cannot: CannotMake | null, };

export type NewProjectStandingInput = Record<symbol, never>;

export type NewProjectStopInput = Record<symbol, never>;

export type NewProjectWanted = { "kind": "clone", address: string, } | { "kind": "empty", name: string, };

export type PastDefault = {
/**
 * As `repository_refs` lists it, where it is here.
 */
defaultBranch: string,
/**
 * What its numbers are measured against: `origin/main`, or `main` for the local one.
 */
against: string,
/**
 * By the name of each local branch that `repository_refs` lists, but the default one: every commit
 * it holds that the default branch does not, as `git rev-list --count` tells it. `null` where that
 * took too long, and for one branch where a shallow clone ends before the default branch.
 */
commits: { [key in string]: Count | null } | null,
/**
 * Those of them a person most likely keeps though the default branch has all their commits: a
 * long-lived name such as `develop`, one on the newest commit of `against`, which was most likely
 * just made, and two that share a file.
 */
likelyKept: Array<string>, };

/**
 * Every number is `null` where Git took too long to count, and where a shallow clone lacks commits it
 * would have to count.
 */
export type RefFork = { defaultBranch: string,
/**
 * As in `PastDefault`.
 */
against: string,
/**
 * The first commit along first parents that the default branch holds, where a list of the ref's
 * history leaves its own commits. `null` where it holds all of them, where the two share none and
 * where that is not known.
 */
hash: string | null,
/**
 * Every commit that the ref holds and the default branch does not, those its merges brought too:
 * not the rows before `hash`.
 */
commits: Count | null,
/**
 * The commits of the default branch that the ref does not have.
 */
behind: Count | null,
/**
 * The files that differ from the newest commit both have, so that merging the default branch in
 * adds none. `null` also where the two share no commit, and where a partial clone lacks their lists.
 */
changedFiles: Count | null, };

export type RemoteBranch = {
/**
 * Without the remote's.
 */
name: string, hash: string, subject: string, committedAt: Moment | null, };

export type RemoteBranches = { name: string,
/**
 * Newest first.
 */
branches: Array<RemoteBranch>,
/**
 * Past the most that are listed, and those whose commit this computer lacks.
 */
leftOut: Count, };

export type RepositoryRefsInput = { vaultPath: AskedVault, };

export type RepositoryRefsRead = { "kind": "read", refs: ListedRefs, } | { "kind": "unread", why: UnreadWork, };

export type RunId = string;

export type Stash = { hash: string,
/**
 * What the person called it, else the subject of the commit it was made on.
 */
message: string, isNamed: boolean,
/**
 * `null` where it was made on a detached head.
 */
branch: string | null, madeAt: Moment | null, };

export type Submodule = { path: string,
/**
 * The commit it is set to, whatever is checked out in it.
 */
hash: string, };

export type TreePlace = { on: TreeRow,
/**
 * Newest first: up to four, or three where some are folded.
 */
twigs: Array<BranchTwig>, folded: Array<BranchTwig>, };

export type TreeRow = { "kind": "mine", hash: string, } | { "kind": "trunk", hash: string, } | { "kind": "nothing" } | { "kind": "unknown" };

export type TreeTrunk = {
/**
 * The default branch, else the checked-out one; `null` when that is a detached head.
 */
name: string | null,
/**
 * What it is read at: `origin/main`, or `main` for the local one. `null` without a default branch.
 */
against: string | null,
/**
 * The same as my line's where the trunk itself is checked out.
 */
hash: string,
/**
 * The local branches at that commit.
 */
names: Array<string>,
/**
 * Its first 30 commits. `git_repository_history` gives those below, from `hash` on.
 */
rows: Array<string>,
/**
 * Whether there are more. How many is not told, as that takes the whole history.
 */
more: boolean, };

export type UnreadWork = "no-history" | "history-cut" | "code-unreached" | "unreadable";

/**
 * The branch this one follows, as of the last fetch: `origin/main`, or a bare name for a local one.
 */
export type Upstream = { "kind": "held", name: string,
/**
 * `null` where Git took too long to count, and where a shallow clone lacks some of them.
 */
apart: Apart | null, } | { "kind": "gone", name: string, };

export type WhichLook = "latest" | "before";

/**
 * `main` for the main checkout, else one of a linked worktree.
 */
export type WorktreeId = string;
