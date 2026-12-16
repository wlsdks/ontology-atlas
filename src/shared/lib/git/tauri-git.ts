import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

import { type NativeErrorLookup, nativeErrorMessage } from '../desktop-shell/native-error';

/**
 * Typed wrappers over the Tauri commands in `src-tauri/src/git/`, which owns the contract. The
 * trust invariants of `git.rs` hold here too: push and pull only on explicit opt-in, no automatic
 * `git init`, and every call follows a user click. Without Tauri every wrapper returns `null`.
 * Expected failures reject with a string that `gitErrorMessage` turns into one line.
 */

type GitChangeStatus = 'added' | 'modified' | 'deleted' | 'renamed';

/** Rust `SummaryVerdict`: a summary note whose membership moved after its description. */
export interface GitSummaryVerdict {
  slug: string;
  bodyChangedAt: string;
  membershipChangedAt: string;
  behindByMs: number;
  /** `max(1, round(behindByMs / day))`, computed in Rust. */
  daysBehind: number;
  childCount: number;
}

/** Rust `SummaryFreshnessAnswer`. */
export interface GitSummaryFreshness {
  /** False when Git could not be asked at all, as in a folder outside a repository. */
  checked: boolean;
  verdicts: GitSummaryVerdict[];
  /** The slugs whose history was not read: Git failed, a revision was past a bound, or time ran out. */
  unavailable: string[];
}

/**
 * Freshness verdicts for the summary notes `slugs` names, judged by Rust's rule. `request` rises
 * with each call; Rust answers `cancelled` to a call a higher one for the same folder replaced.
 */
export async function gitSummaryFreshness(
  vaultPath: string,
  slugs: string[],
  request: number,
): Promise<GitSummaryFreshness | null> {
  const invoke = nativeInvoke();
  return invoke ? invoke<GitSummaryFreshness>('summary_freshness', { vaultPath, slugs, request }) : null;
}

/** Rust `ChangeEntry` (serde camelCase). */
export interface GitChangeEntry {
  path: string;
  status: GitChangeStatus;
  kind: string | null;
  slug: string;
  renamedFrom: string | null;
}

/** Rust `SnapshotCounts`. */
interface GitSnapshotCounts {
  added: number;
  modified: number;
  deleted: number;
  renamed: number;
  total: number;
}

/** Rust `GitStatusResult`. */
export interface GitStatusResult {
  initialized: boolean;
  repoRoot: string | null;
  branch: string | null;
  /** Upstream ref (e.g. origin/main); `null` means push is unavailable. */
  upstream: string | null;
  changedCount: number;
  /** `[ahead, behind]` as of the last fetch; both `null` with no upstream. */
  ahead: number | null;
  behind: number | null;
  /**
   * The full ids `ahead` counts (`@{u}..HEAD`), newest first and repository-wide, at most 200
   * while `ahead` stays exact. Absent without an upstream, when git could not list them, or from
   * an older bridge: then nothing says which listed commit is pushed.
   */
  aheadHashes?: string[];
  /** More commits are only here than `aheadHashes` holds; absent with it. */
  aheadIdsCut?: boolean;
  /**
   * Commits only here that are not merges, repository-wide; absent with `aheadHashes`, and when
   * the vault is the repository's root, where nothing lies outside it.
   */
  aheadWithoutMerges?: number;
  /** Of those, the ones touching the vault folder, as `gitHistory` lists it; absent with them. */
  aheadInFolder?: number;
  /** Already-staged paths outside the vault; the snapshot leaves them alone (informational). */
  stagedOutsideVault: string[];
  /**
   * Whether a remote named `origin` exists, read locally. Absent means unknown, never "no remote": an
   * older bridge does not send it.
   */
  hasOrigin?: boolean;
  /** HEAD names a commit, not a branch; `branch` then reads `HEAD`. Absent means unknown. */
  detached?: boolean;
  /** Short hash of the commit HEAD names; `null` before the first commit. Absent means unknown. */
  headShortHash?: string | null;
  /** Full HEAD identity for a push bound to this status read. */
  headHash?: string | null;
  /**
   * A merge or rebase git stopped in the middle of; Commit, Pull and Push wait until it is finished
   * in a terminal. Absent means none, or an older bridge.
   */
  operation?: "merge" | "rebase" | null;
}

/** Rust `PushOutcome` — a failed push is guidance, not a crash: the commit is already local. */
interface GitPushOutcome {
  pushed: boolean;
  remoteUrl: string | null;
  message: string | null;
  guidance: string | null;
}

interface GitPushOnlyOutcome {
  pushed: boolean;
  upstreamSet: boolean;
  message: string | null;
  guidance: string | null;
}

/** Push the displayed commit without adding or committing any working files. */
export async function gitPushOnly(
  vaultPath: string,
  expectedBranch: string,
  expectedHead: string,
  expectedUpstream: string | null,
  setUpstream: boolean,
): Promise<GitPushOnlyOutcome | null> {
  const invoke = nativeInvoke();
  return invoke ? invoke<GitPushOnlyOutcome>('git_push_only', {
    vaultPath, expectedBranch, expectedHead, expectedUpstream, setUpstream,
  }) : null;
}

/** Rust `GitSnapshotResult`. */
export interface GitSnapshotResult {
  committed: boolean;
  /** `"no-changes"`, or `null` when a commit was made. */
  reason: string | null;
  commitHash: string | null;
  subject: string | null;
  summary: string | null;
  counts: GitSnapshotCounts;
  files: GitChangeEntry[];
  stagedOutsideVault: string[];
  /** Populated only when push was opted into. */
  push: GitPushOutcome | null;
}

/** Rust `GitCommitInfo`. */
export interface GitCommitInfo {
  shortHash: string;
  hash: string;
  subject: string;
  relativeTime: string;
  isoTime: string;
  /**
   * `kind` is read from the file on disk now, so it is `null` for deleted files. A merge's are what
   * it brought onto the first-parent line, as `gitCommitDiff` shows.
   */
  files: GitChangeEntry[];
  /** More than one parent: a row whose files name no concept reads "brought in". Absent on older bridges. */
  isMerge?: boolean;
}

/** Rust `GitFetchResult` — fetch only; the working tree is not touched. */
export interface GitFetchResult {
  ok: boolean;
  /** Upstream ref; empty string plus `ok: false` when there is none. */
  upstream: string;
  /** Divergence re-measured **immediately after** the fetch. */
  ahead: number | null;
  behind: number | null;
  summary: string;
}

/** Rust `SnapshotCounts`: the changes of one diff by status. */
export interface GitChangeCounts {
  added: number;
  modified: number;
  deleted: number;
  renamed: number;
  total: number;
}

/** Rust `GitDiffResult`. */
export interface GitDiffResult {
  count: number;
  files: GitChangeEntry[];
  diff: string;
  tooLarge: boolean;
  /** The snapshot subject Rust predicts for `files`. */
  summary: string;
  /** `files` by status, from the same reply. */
  counts: GitChangeCounts;
}

/** Rust `GitPullResult`. */
export interface GitPullResult {
  ok: boolean;
  upstream: string;
  /** Files the pull changed in the whole repository; null when that could not be counted. */
  changedFiles: number | null;
}

/** Rust `GitInitResult`. */
export interface GitInitResult {
  initialized: boolean;
  /** `'already'` when it was already a repo, `null` when it was just started. */
  reason: string | null;
  repoRoot: string;
  branch: string | null;
  changedCount: number;
}

/** Rust `GitSetRemoteResult`. */
export interface GitSetRemoteResult {
  ok: boolean;
  /** Always `'origin'`. */
  remote: string;
  url: string;
  replaced: string | null;
}

/** Rust `GitProbe` — does this machine have git. */
export interface GitProbeResult {
  installed: boolean;
  /** Raw `git --version` output — shown to the user verbatim. */
  version: string | null;
  platform: 'macos' | 'windows' | 'linux';
}

/**
 * Read-only check that git is installed; a typed signal lets the UI choose platform-specific install
 * guidance.
 */
export async function gitProbe(): Promise<GitProbeResult | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<GitProbeResult>('git_probe');
}

/**
 * Start tracking this folder (`git init`) only when the user presses it; never call automatically.
 * The Rust side only inits, it never chains into add, commit or push.
 */
export async function gitInit(vaultPath: string): Promise<GitInitResult | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<GitInitResult>('git_init', { vaultPath });
}

/**
 * Pass only a URL the user typed; never suggest or detect one. Registering sends nothing: a push
 * needs another press through `gitSnapshot({ push: true })`.
 */
export async function gitSetRemote(
  vaultPath: string,
  url: string,
): Promise<GitSetRemoteResult | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<GitSetRemoteResult>('git_set_remote', { vaultPath, url });
}

/** Rust `GitDocumentDiffResult`. */
export interface GitDocumentDiffResult {
  path: string;
  /** Unified diff with the whole document as context; empty when `tooLarge`. */
  diff: string;
  untracked: boolean;
  /** `true` when the document is too long to send whole; the caller falls back to its hunks. */
  tooLarge: boolean;
}

/**
 * One document with the whole of it around its changes — the working file against `HEAD`,
 * or, with `source`, what that commit did to it. Read-only.
 */
export async function gitDocumentDiff(
  vaultPath: string,
  relativePath: string,
  source?: string,
  /** The name the document had, when it was just renamed, so git can pair the two. */
  previousPath?: string | null,
): Promise<GitDocumentDiffResult | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<GitDocumentDiffResult>('git_document_diff', {
    vaultPath,
    relativePath,
    source: source ?? null,
    previousPath: previousPath ?? null,
  });
}

/** Rust `GitRestoreResult`. */
export interface GitRestoreResult {
  restored: boolean;
  path: string;
  source: string;
  /** What the document was before: `added` | `modified` | `deleted` | `renamed`, or `null` when it was clean. */
  previousStatus: string | null;
}

/**
 * Called only from a confirm button. Rust touches one path inside the vault and refuses a
 * never-committed file or a source whose frontmatter identity differs; nothing is committed.
 */
export async function gitRestoreFile(
  vaultPath: string,
  relativePath: string,
  source: string,
): Promise<GitRestoreResult | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<GitRestoreResult>('git_restore_file', { vaultPath, relativePath, source });
}

export async function gitStatus(vaultPath: string): Promise<GitStatusResult | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<GitStatusResult>('git_status', { vaultPath });
}

/** What Merged may read for a project that records no code folder (`git_enclosing_repository`). */
export interface EnclosingRepository {
  /** The work tree to read; null when the person has to choose one. */
  root: string | null;
  /** The project above an Atlas-made `<project>/atlas` folder when Git tracks none of it. */
  untrackedProject: string | null;
}

/**
 * Asked for a project that records no code folder (`''` with no project node). The native side
 * decides it (`src-tauri/src/git/enclosing.rs`).
 */
export async function gitEnclosingRepository(vaultPath: string, projectSlug: string): Promise<EnclosingRepository | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<EnclosingRepository>('git_enclosing_repository', { vaultPath, projectSlug });
}

/**
 * Starts Git (`git init`) in the project `gitEnclosingRepository` named untracked, only when the
 * person presses it. Rust derives the folder itself and refuses any other; it never adds or commits.
 */
export async function gitInitProject(vaultPath: string, projectSlug: string): Promise<GitInitResult | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<GitInitResult>('git_init_project', { vaultPath, projectSlug });
}

/**
 * Commits the vault scope only, and only after an explicit click. With nothing to record, a push
 * still sends recorded steps. `setUpstream` is only for an explicit "send this branch" press;
 * never derive it from a missing upstream alone.
 */
export async function gitSnapshot(
  vaultPath: string,
  options: { message?: string | null; push?: boolean; setUpstream?: boolean } = {},
): Promise<GitSnapshotResult | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<GitSnapshotResult>('git_snapshot', {
    vaultPath,
    message: options.message ?? null,
    push: options.push ?? false,
    setUpstream: options.setUpstream ?? false,
  });
}

export async function gitHistory(
  vaultPath: string,
  limit = 10,
  /** Repository-relative document path (as `GitChangeEntry.path`) to scope the log to one document. */
  path?: string,
): Promise<GitCommitInfo[] | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<GitCommitInfo[]>('git_history', { vaultPath, limit, path: path ?? null });
}

export async function gitDiff(
  vaultPath: string,
  options?: { includePatch?: boolean },
): Promise<GitDiffResult | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<GitDiffResult>('git_diff', { vaultPath, includePatch: options?.includePatch ?? true });
}

/** Rust `GitCommitDiffResult`: the patch alone, as the commit's files come with its `gitHistory` row. */
export interface GitCommitDiffResult {
  diff: string;
  tooLarge: boolean;
}

/** The vault-scoped patch one commit wrote; `gitDiff` is the uncommitted working tree. */
export async function gitCommitDiff(
  vaultPath: string,
  hash: string,
): Promise<GitCommitDiffResult | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<GitCommitDiffResult>('git_commit_diff', { vaultPath, hash });
}

/** Pull from upstream — opt-in network use, **only after an explicit click**. */
export async function gitPull(vaultPath: string): Promise<GitPullResult | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<GitPullResult>('git_pull', { vaultPath });
}

/** The one network call that changes no local file; still only after an explicit click. */
export async function gitFetch(vaultPath: string): Promise<GitFetchResult | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<GitFetchResult>('git_fetch', { vaultPath });
}

/**
 * Rust answers `<code>: <git's own words>` (`src-tauri/src/coded_error.rs`): the sentence is chosen
 * here in the reader's locale, with git's stderr in parentheses. No lookup returns it untouched.
 */
export function gitErrorMessage(error: unknown, lookup?: NativeErrorLookup): string {
  return nativeErrorMessage(error, lookup);
}

/** When one repository path last changed, as `git_paths_last_change` reports it. */
export interface GitPathLastChange {
  /** The key exactly as passed — a `path:` value or a vault-relative document path. */
  path: string;
  exists: boolean;
  /** A folder changes whenever anything under it does: weaker evidence than a file. */
  isDir: boolean;
  /**
   * ISO time of the commit that dates the path in the walk window, else null: a cited file's newest
   * commit, a concept document's first commit holding its present bytes.
   */
  lastChangedAt: string | null;
  /** Hash of that commit; a concept document's is where its cited files are re-read. */
  lastCommit?: string | null;
}

/** One cited file at a commit and in the working tree, as `git_evidence_text_pairs` reads it. */
export interface GitEvidenceTextPair {
  path: string;
  commit: string;
  /** `null` when absent at the commit, binary, not UTF-8, over 1 MiB or refused. */
  before: string | null;
  after: string | null;
}

/**
 * Reads each moved (commit, `path:`) pair so the shared normalizer can tell a comment-only change
 * from a code change. Bounded on the Rust side; `null` without the bridge.
 */
export async function gitEvidenceTextPairs(
  vaultPath: string,
  pairs: readonly { path: string; commit: string }[],
): Promise<GitEvidenceTextPair[] | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<GitEvidenceTextPair[]>('git_evidence_text_pairs', {
    vaultPath,
    pairs: pairs.map(({ path, commit }) => ({ path, commit })),
  });
}

/**
 * Last change per path in one Git walk. `repoPaths` are repository-relative (`path:`
 * values); `vaultPaths` are vault-relative document paths the Rust side resolves through
 * the vault's own pathspec. `null` without the bridge.
 */
export async function gitPathsLastChange(
  vaultPath: string,
  repoPaths: readonly string[],
  vaultPaths: readonly string[],
): Promise<GitPathLastChange[] | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<GitPathLastChange[]>('git_paths_last_change', {
    vaultPath,
    repoPaths: [...repoPaths],
    vaultPaths: [...vaultPaths],
  });
}

/** One dated path of `git_dates_since`. */
export interface GitDatedRow extends GitPathLastChange {
  /** A concept document, not a cited path: one name can be both, with two dates. */
  document: boolean;
  /**
   * For a cited path, an opaque name of its version on disk. `null` when it was written within two
   * seconds: compare its text again.
   */
  stamp: string | null;
}

/** Rust `DatesSince`. */
export interface GitDatesSince {
  /** Sent back with the next ask; `null` when these rows may not be kept. */
  history: string | null;
  /** History is not the one named, or moved while it was read: no rows, ask for everything again. */
  reset: boolean;
  rows: GitDatedRow[];
}

export interface GitDatesAsk {
  /** The history the caller's rows were read under, or `null` when it holds none. */
  history: string | null;
  /** Paths the caller has no row for; Git is asked only about those. */
  vaultPaths: readonly string[];
  repoPaths: readonly string[];
  /** Cited paths the caller has a row for: a row comes back only for one whose file changed on disk. */
  seenRepoPaths: readonly { path: string; stamp: string | null }[];
}

/** What changed in the dates since an earlier answer. `null` without the bridge. */
export async function gitDatesSince(vaultPath: string, ask: GitDatesAsk): Promise<GitDatesSince | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<GitDatesSince>('git_dates_since', { vaultPath, ...ask });
}
