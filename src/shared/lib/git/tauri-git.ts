import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import { withinAppWriteWindow } from '@/shared/lib/edit-provenance/app-write-windows';

import { nativeErrorMessage } from '../desktop-shell/native-error';
import { failureCodeOf, type FailureLookup } from '../failures/failure-code';
import { inTurn } from './repository/turn-wait';

/**
 * Typed wrappers over the Tauri commands in `src-tauri/crates/git-review/src/`, which owns the contract. The
 * trust invariants of `lib.rs` there hold here too: push and pull only on explicit opt-in, no automatic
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
  /** The slugs whose history is cut short, as in a shallow clone, before it says which of the two moved last. */
  cutShort: string[];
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
  /** The file's time when this row was read; `null` for a deleted file and a commit's own rows. */
  readAt: number | null;
}

/** Rust `GitStatusResult`. */
export interface GitStatusResult {
  initialized: boolean;
  /** The folder is a bare repository, a `.git` folder or inside one: no repository is offered there. Absent otherwise. */
  holdsGitData?: boolean;
  repoRoot: string | null;
  branch: string | null;
  /** Upstream ref (e.g. origin/main); `null` means push is unavailable. */
  upstream: string | null;
  changedCount: number;
  /**
   * Documents that may be changed or not, none of them in `changedCount`: only this repository's own
   * settings name the filter that would tell, and Atlas does not start it. Absent from an older
   * bridge.
   */
  uncompared?: string[];
  /** `[ahead, behind]` as of the last fetch; both `null` with no upstream. */
  ahead: number | null;
  behind: number | null;
  /** The commit the upstream stood on at the last fetch; absent with no upstream. */
  upstreamHash?: string;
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
  /** Already-staged paths outside the vault (informational). */
  stagedOutsideVault: string[];
  /**
   * Whether a remote named `origin` exists, read locally. Absent means unknown, never "no remote": an
   * older bridge does not send it.
   */
  hasOrigin?: boolean;
  /** Where `origin` is, without what signs in with it. Absent where one press could not change it: none, several addresses, or another one to push to. */
  originAddress?: string;
  /** The address holds a user name or a token, which `originAddress` leaves out. Without that one there is an address whose text is told to nobody: where it signs in cannot be read. */
  originHidesSignIn?: boolean;
  /** HEAD names a commit, not a branch; `branch` then reads `HEAD`. Absent means unknown. */
  detached?: boolean;
  /** Short hash of the commit HEAD names; `null` before the first commit. Absent means unknown. */
  headShortHash?: string | null;
  /** Full HEAD identity for a push bound to this status read. */
  headHash?: string | null;
  /** An act git stopped in the middle of; Pull and Push wait until it ends. Absent means none, or an older bridge. */
  operation?: GitOperation | null;
}

/** An act git can stop in the middle of. `patches` is `git am`. */
export type GitOperation = "merge" | "rebase" | "patches" | "cherry-pick" | "revert" | "bisect";

/** Rust `PushOutcome`: a failed push is guidance, not a crash, since the commits are already local. */
export interface GitPushOnlyOutcome {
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
  return invoke ? inTurn(vaultPath, 'push', () => invoke<GitPushOnlyOutcome>('git_push_only', {
    vaultPath, expectedBranch, expectedHead, expectedUpstream, setUpstream,
  })) : null;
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
  /** The message below its subject, without its trailers. Absent on older bridges, as all below. */
  body?: string;
  /** The body was longer than one row sends. */
  bodyCut?: boolean;
  author?: string;
  /** `Co-authored-by` names, without their addresses and without the author's. */
  coAuthors?: string[];
  /** `null` for a first commit, and for one whose parent a shallow clone left out. */
  firstParent?: string | null;
  /** Over the folder's documents; `null` when one of them could not be compared. */
  words?: GitWordCounts | null;
}

interface GitWordCounts {
  added: number;
  removed: number;
}

/** Rust `GitFetchResult` — fetch only; the working tree is not touched. */
export interface GitFetchResult {
  ok: boolean;
  /** Upstream ref; empty string plus `ok: false` when there is none. */
  upstream: string;
  /** Divergence re-measured **immediately after** the fetch. */
  ahead: number | null;
  behind: number | null;
  /** What Git said, or with `ok: false` the code of why nothing was asked. */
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
  /** Files `diff` leaves out: a name says secret, or the file holds what such a file held. */
  withheld?: string[];
}

/** Rust `GitPullResult`. */
export type GitPullResult = (
  | {
      ok: true;
      upstream: string;
      /** Files the pull changed in the whole repository; null when that could not be counted. */
      changedFiles: number | null;
    }
  | {
      /**
       * Nothing was pulled: the merge would write over `inWay`, files that are ignored or untracked
       * and so in no commit. All of them, from the repository's top; one ending in `/` is a folder.
       */
      ok: false;
      inWay: string[];
      changed?: undefined;
      failed?: undefined;
    }
  /** Nothing was merged over `changed`, files with changes in no commit. All of them, from the same top. */
  | { ok: false; inWay?: undefined; changed: string[]; failed?: undefined }
  /** The error it failed with, given this way only where one of the lists has something to tell. */
  | { ok: false; inWay?: undefined; changed?: undefined; failed: string }
) & {
  /**
   * Texts of the person's that are not at their place `name` but in `heldBy`, a file in Git's folder,
   * whichever way this pull ended. Every pull names them until somebody takes them away. `name` is empty
   * where the list of names was lost, and where `isNote`: then `heldBy` holds no text, but Atlas's note
   * of where an earlier press left edits, which nobody can follow.
   */
  kept?: { name: string; heldBy: string; isNote: boolean }[];
  /**
   * Stashes new since this press, with edits of the person's that are not in the folder: a merge that
   * failed took them, or they did not fit what came, also where `ok` is true.
   */
  stashes?: string[];
  /** Commits that hold such edits, where they could not be put on that list. */
  commits?: string[];
  /** Stashes with the edits of an earlier press that was cut off. This one found them, and says so once. */
  earlierStashes?: string[];
  /** Commits that hold those, where they could not be put on that list. */
  earlierCommits?: string[];
};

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
  return inTurn(vaultPath, 'settings', () => invoke<GitInitResult>('git_init', { vaultPath }));
}

/**
 * Pass only a URL the user typed; never suggest or detect one. Registering sends nothing: a push
 * needs another press through `gitPushOnly`.
 */
export async function gitSetRemote(
  vaultPath: string,
  url: string,
): Promise<GitSetRemoteResult | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return inTurn(vaultPath, 'settings', () => invoke<GitSetRemoteResult>('git_set_remote', { vaultPath, url }));
}

/** Rust `GitDocumentDiffResult`. */
export interface GitDocumentDiffResult {
  path: string;
  /** Unified diff with the whole document as context; empty when `tooLarge`. */
  diff: string;
  untracked: boolean;
  /** `true` when the document is too long to send whole; the caller falls back to its hunks. */
  tooLarge: boolean;
  /** Why the text is not sent: a secret name or what such a file held, or a link; `diff` is then empty. */
  withheld?: 'secretName' | 'notAFile' | null;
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
export type GitRestoreResult =
  | {
      state: 'done';
      /** `false` when the document already had the text of `source`. */
      restored: boolean;
      /** Whether the document differs from the last commit after the restore. */
      uncommitted: boolean;
      path: string;
      source: string;
      /** What the document was before: `added` | `modified` | `deleted` | `renamed`, or `null` when it was clean. */
      previousStatus: string | null;
      /** For `gitPutBack`; `null` when nothing was replaced or it could not be held. */
      putBack: number | null;
      /** What stood there went to the Trash. */
      trashed: boolean;
      /** The text that was staged stays so, since another Git held the index all the while. */
      stillStaged: boolean;
    }
  /** No room to hold the text, and nothing changed. Asked again with `unheld`, it goes there. */
  | { state: 'noRoom'; goes: 'trash' | 'lost' };

/** Rust `RestoreOver`: what the page showed of the document whose content goes. */
export type GitRestoreOver = { readAt: number } | { unheld: { readAt: number; goes: 'trash' | 'lost' } } | 'deleted' | 'unchanged';

/** What a restore replaces, from the uncommitted row on screen; none means the document had no change. */
export function restoreOverOf(shown: GitChangeEntry | undefined): Exclude<GitRestoreOver, { unheld: unknown }> {
  if (!shown) return 'unchanged';
  return shown.readAt === null ? 'deleted' : { readAt: shown.readAt };
}

/**
 * Called only from a confirm button. Rust touches one path inside the vault and refuses a
 * never-committed file or a source whose frontmatter identity differs; nothing is committed.
 */
export async function gitRestoreFile(
  vaultPath: string,
  relativePath: string,
  source: string,
  over: GitRestoreOver,
): Promise<GitRestoreResult | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return withinAppWriteWindow(vaultPath, () => inTurn(vaultPath, 'file', () => invoke<GitRestoreResult>('git_restore_file', { vaultPath, relativePath, source, over })));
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
 * decides it (`src-tauri/crates/git-history/src/enclosing.rs`).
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
  return inTurn(vaultPath, 'settings', () => invoke<GitInitResult>('git_init_project', { vaultPath, projectSlug }));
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

/** `null` also in a folder outside a repository, where no change is counted: that is no failure. */
export async function gitDiff(
  vaultPath: string,
  options?: { includePatch?: boolean },
): Promise<GitDiffResult | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<GitDiffResult>('git_diff', { vaultPath, includePatch: options?.includePatch ?? true }).catch((error: unknown) => {
    if (failureCodeOf(error) === 'git-repo-missing') return null;
    throw error;
  });
}

/** Rust `GitCommitDiffResult`: the patch alone, as the commit's files come with its `gitHistory` row. */
export interface GitCommitDiffResult {
  diff: string;
  tooLarge: boolean;
  /** As `GitDiffResult.withheld`. */
  withheld?: string[];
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
  return withinAppWriteWindow(vaultPath, () => inTurn(vaultPath, 'pull', () => invoke<GitPullResult>('git_pull', { vaultPath })));
}

/** The one network call that changes no local file; still only after an explicit click. */
export async function gitFetch(vaultPath: string): Promise<GitFetchResult | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return inTurn(vaultPath, 'fetch', () => invoke<GitFetchResult>('git_fetch', { vaultPath }));
}

/**
 * When the branch this one follows was last fetched, by any program: milliseconds, or `null` when no
 * fetch is on record. The one fact the bar takes from `git_incoming`.
 */
export async function gitLastFetch(vaultPath: string): Promise<number | null> {
  const incoming = await nativeInvoke()?.<{ lastCheck: number | null }>('git_incoming', { vaultPath });
  return incoming?.lastCheck ?? null;
}

/**
 * Whether the repository has a `pre-push` hook. `git_push_only` starts no hook, so a push from Atlas
 * leaves it out. The one fact the bar takes from `git_repository_changes`.
 */
export async function gitPushSkipsHook(vaultPath: string): Promise<boolean> {
  const changes = await nativeInvoke()?.<{ hooks: { prePush: boolean } }>('git_repository_changes', { vaultPath });
  return changes?.hooks.prePush ?? false;
}

/** Changed files of the whole repository; `null` while Git cannot count them, as under a lock. */
export async function gitChangedFileCount(vaultPath: string): Promise<number | null> {
  return (await nativeInvoke()?.<number | null>('git_changed_file_count', { vaultPath })) ?? null;
}

/**
 * Rust answers `<code>: <git's own words>` (`src-tauri/crates/atlas-contract/src/coded_error.rs`): the sentence is chosen
 * here in the reader's locale, with git's stderr in parentheses. No lookup returns it untouched.
 */
export function gitErrorMessage(error: unknown, lookup?: FailureLookup): string {
  return nativeErrorMessage(error, lookup);
}
