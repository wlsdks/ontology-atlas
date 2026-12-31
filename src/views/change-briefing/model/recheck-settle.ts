import { withEdits, type ProposedEdit } from '@/features/library-rounds';
import { failureCodeOf } from '@/shared/lib/failures/failure-code';
import { markEvidenceChecked } from '@/shared/lib/vault-folder/native-vault/tauri-vault-edit';
import type { GitHold, ListedRow, RecheckCommitResult, RecheckDocumentWrite, RecheckGitState, RecheckUndoResult, SeenPart } from '@/shared/lib/git/tauri-recheck';

/**
 * A person's Still true on Recheck: the scheduled recheck's own mark, written and committed by its
 * own writer (decision `docs/records/decisions/2026-12-17-recheck-press-may-write-evidence-checked-b105d2c9-76ca-49d7-8986-0a1b899a6d7c.md`).
 */

/** The round id the recheck's commit journal files a press under; a scheduled run's is its schedule's. */
export const RECHECK_PAGE_ROUND = 'recheck-page';

export interface SettleTarget {
  /** The row's key on the page. */
  key: string;
  docSlug: string;
  /** What the row stood on when it was listed; null when the list had already fallen behind it. */
  seen: SeenPart | null;
  /** What the person accepted into the document, made with the mark in one commit. */
  edits?: readonly ProposedEdit[];
}

/** One press that committed, so one Undo can take it back. */
export interface SettledPress {
  commit: string;
  /** Rows the commit marked, each with its vault-relative document. */
  rows: { key: string; path: string }[];
}

/** The rows a press left as they were, by why; each is a row's key. */
interface LeftRows {
  /** The document changed after the list was read. */
  edited: string[];
  /** The document holds an edit Git has not committed, which a commit of the mark would take along. */
  uncommitted: string[];
  /** Its frontmatter takes no line without another change. */
  unmarkable: string[];
  unread: string[];
  /** Their code changed after they were listed. */
  moved: string[];
  /** They were listed at a commit this branch does not hold. */
  offBranch: string[];
  /** A correction of theirs waits on the branch beside the default one, and a mark over the old words would hide it. */
  awaitsMerge: string[];
}

/** Documents someone saved over while a press was committed. */
export interface SavedMeanwhile {
  /** The commit holds what they saved. */
  rewritten: string[];
  /** The text on disk is not the committed one, which no Undo takes back. */
  diskDiffers: string[];
}

/** Atlas never asked Git: another change of its own went on too long, or it is closing. */
export interface NotBegun {
  kind: 'not-begun';
  code: 'act-busy' | 'app-closing';
}

function notBegun(error: unknown): NotBegun | null {
  const code = failureCodeOf(error);
  return code === 'act-busy' || code === 'app-closing' ? { kind: 'not-begun', code } : null;
}

export type SettleOutcome =
  | ({ kind: 'settled'; press: SettledPress } & SavedMeanwhile & LeftRows)
  | ({ kind: 'edited' } & LeftRows)
  | { kind: 'held'; reason: GitHold['reason']; detail: string }
  | { kind: 'head-moved' }
  | { kind: 'refused'; detail: string }
  | NotBegun
  | { kind: 'failed'; detail: string };

export type UndoOutcome =
  | { kind: 'undone'; keys: string[] }
  | { kind: 'held'; reason: GitHold['reason']; detail: string }
  | NotBegun
  | { kind: 'refused'; detail: string }
  /** The answer is merged, or its document changed after it. */
  | { kind: 'nothing-to-undo' };

export interface SettleBridge {
  state(listed?: readonly ListedRow[]): Promise<RecheckGitState | null>;
  read(path: string): Promise<string | null>;
  /** Those of `paths` with an edit Git has not committed. */
  uncommitted(paths: readonly string[]): Promise<readonly string[]>;
  commit(input: { roundId: string; passId: string; expectedHead: string; message: string; documents: readonly RecheckDocumentWrite[]; seen: readonly SeenPart[] }): Promise<RecheckCommitResult | null>;
  undo(input: { runCommit: string; paths: readonly string[]; message: string }): Promise<RecheckUndoResult | null>;
}

const plural = (count: number) => (count === 1 ? 'concept' : 'concepts');

export function stillTrueMessage(slugs: readonly string[]): string {
  return [`docs: mark ${slugs.length} ${plural(slugs.length)} still true against the code`, '', 'Marked by a person on Recheck:', ...slugs.map((slug) => `- ${slug}`)].join('\n') + '\n';
}

export function correctedMessage(slugs: readonly string[]): string {
  return [`docs: correct ${slugs.length} ${plural(slugs.length)} against the code`, '', 'Accepted by a person in Review:', ...slugs.map((slug) => `- ${slug}`)].join('\n') + '\n';
}

export function stillTrueUndoMessage(slugs: readonly string[]): string {
  return [`docs: undo still true on ${slugs.length} ${plural(slugs.length)}`, '', ...slugs.map((slug) => `- ${slug}`)].join('\n') + '\n';
}

export const documentPath = (slug: string) => `${slug}.md`;
export const detailOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const slugOf = (path: string) => path.replace(/\.md$/, '');

/**
 * Marks each target's document with the commit it was listed at and commits just those documents on
 * the current `HEAD`. One whose code changed since is left as it is and named in `moved`, and one listed
 * on another branch in `offBranch`. A document
 * with an edit Git has not committed is left as it is and named in `uncommitted`, one the mark cannot
 * be added to by that line alone in `unmarkable`, one that says something else by now in `edited`, and
 * one that cannot be read in `unread`. `refused` is Git's answer to
 * the commit; a press that stops before one is `failed`.
 */
export async function settleStillTrue(bridge: SettleBridge, targets: readonly SettleTarget[], passId: string): Promise<SettleOutcome> {
  let state: RecheckGitState | null;
  try {
    state = await bridge.state();
  } catch (error) {
    return { kind: 'failed', detail: detailOf(error) };
  }
  if (!state?.repository || !state.head) return { kind: 'failed', detail: state?.repository === false ? 'no Git repository' : 'Git did not answer' };
  if (state.hold) return { kind: 'held', reason: state.hold.reason, detail: state.hold.detail };
  const head = state.head;
  const edited: string[] = [];
  const uncommitted: string[] = [];
  const unmarkable: string[] = [];
  const unread: string[] = [];
  const moved: string[] = [];
  const seen: SeenPart[] = [];
  const documents: RecheckDocumentWrite[] = [];
  const keyByPath = new Map<string, string>();
  // Unanswered, the commit's own check still leaves such a document alone.
  const unsaved = new Set(await bridge.uncommitted(targets.map((target) => documentPath(target.docSlug))).catch(() => []));
  for (const target of targets) {
    const path = documentPath(target.docSlug);
    if (unsaved.has(path)) {
      uncommitted.push(target.key);
      continue;
    }
    if (target.seen === null) {
      moved.push(target.key);
      continue;
    }
    const read = await bridge.read(path).then((text) => ({ text }), (error: unknown) => ({ error }));
    if ('error' in read) {
      unread.push(target.key);
      continue;
    }
    const before = read.text;
    const text = before === null ? null : withEdits(before, target.edits ?? []);
    const marked = text === null ? null : await markEvidenceChecked(text, target.seen.head).then((after) => ({ after }), (error: unknown) => ({ error }));
    if (marked && 'error' in marked) return { kind: 'failed', detail: detailOf(marked.error) };
    const after = marked?.after ?? null;
    if (before === null || text === null) edited.push(target.key);
    else if (after === null) unmarkable.push(target.key);
    else {
      documents.push({ path, before, after });
      seen.push(target.seen);
      keyByPath.set(path, target.key);
    }
  }
  const left: LeftRows = { edited, uncommitted, unmarkable, unread, moved, offBranch: [], awaitsMerge: [] };
  if (documents.length === 0) return { kind: 'edited', ...left };
  const result = await bridge
    .commit({ roundId: RECHECK_PAGE_ROUND, passId, expectedHead: head, message: (targets.some((target) => target.edits) ? correctedMessage : stillTrueMessage)(documents.map((document) => slugOf(document.path))), documents, seen })
    .catch((error: unknown) => notBegun(error) ?? ({ outcome: 'refused', detail: detailOf(error) } as RecheckCommitResult));
  if (!result) return { kind: 'failed', detail: 'Git did not answer' };
  if ('kind' in result) return result;
  for (const path of result.changedMeanwhile ?? []) edited.push(keyByPath.get(path)!);
  for (const path of result.codeMoved ?? []) moved.push(keyByPath.get(path)!);
  for (const path of result.offBranch ?? []) left.offBranch.push(keyByPath.get(path)!);
  for (const path of result.awaitsMerge ?? []) left.awaitsMerge.push(keyByPath.get(path)!);
  switch (result.outcome) {
    case 'committed': {
      const differs = new Set(result.diskDiffers);
      const keysOf = (paths: readonly string[]) => paths.map((path) => keyByPath.get(path)!);
      const saved = { rewritten: keysOf(result.rewritten.filter((path) => !differs.has(path))), diskDiffers: keysOf([...differs]) };
      return { kind: 'settled', ...left, ...saved, press: { commit: result.commit ?? head, rows: result.written.map((path) => ({ key: keyByPath.get(path)!, path })) } };
    }
    case 'nothing':
      return { kind: 'edited', ...left };
    case 'held':
      return { kind: 'held', reason: result.hold?.reason ?? 'git', detail: result.hold?.detail ?? '' };
    case 'head-moved':
      return { kind: 'head-moved' };
    case 'refused':
      return { kind: 'refused', detail: result.detail ?? '' };
  }
}

/** Commits the bytes each document had before `press`, for those still exactly as the press left them. */
export async function undoStillTrue(bridge: SettleBridge, press: SettledPress): Promise<UndoOutcome> {
  const paths = press.rows.map((row) => row.path);
  const result = await bridge
    .undo({ runCommit: press.commit, paths, message: stillTrueUndoMessage(paths.map(slugOf)) })
    .catch((error: unknown) => notBegun(error) ?? ({ outcome: 'refused', detail: detailOf(error) } as RecheckUndoResult));
  if (!result) return { kind: 'refused', detail: 'Git did not answer' };
  if ('kind' in result) return result;
  if (result.outcome === 'held') return { kind: 'held', reason: result.hold?.reason ?? 'git', detail: result.hold?.detail ?? '' };
  if (result.outcome === 'gone' || result.outcome === 'nothing') return { kind: 'nothing-to-undo' };
  if (result.outcome !== 'undone') return { kind: 'refused', detail: result.detail ?? result.outcome };
  const undone = new Set(result.undone);
  return { kind: 'undone', keys: press.rows.filter((row) => undone.has(row.path)).map((row) => row.key) };
}
