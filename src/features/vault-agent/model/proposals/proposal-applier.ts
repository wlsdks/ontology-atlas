import type { AgentProposal, ProposalChange, ProposedFileChange } from '../turn-view';
import {
  changesCompetencyQualification,
  SOURCE_BACKED_COMPETENCY_MESSAGE,
} from './competency-qualification-boundary';

/**
 * Applies consented diffs: preflight, checkpoint, exact writes, refresh.
 * Preflight blocks write nothing. Later failures report the confirmed saved prefix.
 */

export interface VaultWritePort {
  createDoc(slug: string, content: string): Promise<unknown>;
  saveDoc(slug: string, content: string, seen: { expectedText: string }): Promise<unknown>;
  /** The current mtime on disk. Undefined when unknown. */
  currentMtime(slug: string): number | undefined;
  refresh(): Promise<void>;
  /** A git save point before applying; null outside git, which the card states. */
  snapshot(label: string): Promise<string | null>;
}

export type ApplyOutcome =
  | { status: 'applied'; snapshotSha: string | null; writtenPaths: string[] }
  | { status: 'conflict'; conflictedPaths: string[] }
  /** `error` is what stopped it, `refreshError` what stopped the re-read after it, both as thrown; the screen says them in its own words. */
  | { status: 'failed'; error: unknown; writtenPaths: string[]; snapshotSha: string | null; refreshError?: unknown };

function slugOf(path: string): string {
  return path.replace(/\.md$/, '');
}

function proposalChangesCompetencyQualification(change: ProposalChange): boolean {
  return change.files.some((file) => changesCompetencyQualification(file.before, file.after));
}

export function planProposalFiles(changes: readonly ProposalChange[]): {
  files: Array<ProposedFileChange & { expectedMtime?: number }>;
  conflict: { path: string; summary: string } | null;
} {
  const chains = new Map<string, { change: ProposalChange; file: ProposedFileChange }[]>();
  for (const change of changes) {
    for (const file of change.files) {
      const chain = chains.get(file.path) ?? [];
      chain.push({ change, file });
      chains.set(file.path, chain);
    }
  }
  const files: Array<ProposedFileChange & { expectedMtime?: number }> = [];
  for (const [path, chain] of chains) {
    const last = chain.findLastIndex(({ change }) => change.selected);
    if (last < 0) continue;
    const gap = chain.slice(0, last + 1).find(({ change }) => !change.selected);
    if (gap) return { files: [], conflict: { path, summary: gap.change.summary } };
    files.push({
      path,
      kind: chain[0].file.kind,
      before: chain[0].file.before,
      after: chain[last].file.after,
      expectedMtime: chain[0].change.expectedMtime,
    });
  }
  return { files, conflict: null };
}

function selectionConflictMessage(conflict: { path: string; summary: string }): string {
  return `"${conflict.summary}" is unchecked, but a later selected change to ${conflict.path} ` +
    'builds on it. Select it as well, or uncheck the later change.';
}

export async function applyProposal(
  proposal: AgentProposal,
  port: VaultWritePort,
  options: { snapshotLabel: string },
): Promise<ApplyOutcome> {
  const selected = proposal.changes.filter((change) => change.selected);
  if (selected.length === 0) {
    return { status: 'applied', snapshotSha: null, writtenPaths: [] };
  }
  if (selected.some(proposalChangesCompetencyQualification)) {
    return { status: 'failed', error: SOURCE_BACKED_COMPETENCY_MESSAGE, writtenPaths: [], snapshotSha: null };
  }
  const plan = planProposalFiles(proposal.changes);
  if (plan.conflict) {
    return { status: 'failed', error: selectionConflictMessage(plan.conflict), writtenPaths: [], snapshotSha: null };
  }

  const conflicted: string[] = [];
  for (const change of selected) {
    if (change.expectedMtime === undefined) continue;
    for (const file of change.files) {
      if (file.kind !== 'modify') continue;
      const current = port.currentMtime(slugOf(file.path));
      // An unknown mtime cannot guard: neither invent a conflict nor claim safety.
      if (current === undefined) continue;
      if (current !== change.expectedMtime) conflicted.push(file.path);
    }
  }
  if (conflicted.length > 0) {
    return { status: 'conflict', conflictedPaths: conflicted };
  }

  let snapshotSha: string | null = null;
  if (proposal.snapshotRequested) {
    try {
      snapshotSha = await port.snapshot(options.snapshotLabel);
    } catch (error) {
    // Writing after failing to create a save point makes the promise "this can be undone" false.
      return { status: 'failed', error, writtenPaths: [], snapshotSha: null };
    }
  }

  const written: string[] = [];
  try {
    for (const write of plan.files) {
      const slug = slugOf(write.path);
      if (write.kind === 'create') {
        await port.createDoc(slug, write.after);
      } else {
        if (write.before === null) throw new Error(`"${write.path}" was not read, so it is not replaced`);
        await port.saveDoc(slug, write.after, { expectedText: write.before });
      }
      written.push(write.path);
    }
  } catch (error) {
    const reload: { refreshError?: unknown } = {};
    try {
      await port.refresh();
    } catch (reloadError) {
      reload.refreshError = reloadError;
    }
    return { status: 'failed', error, writtenPaths: written, snapshotSha, ...reload };
  }

  try {
    await port.refresh();
  } catch (error) {
    return { status: 'failed', error, writtenPaths: written, snapshotSha };
  }
  return { status: 'applied', snapshotSha, writtenPaths: written };
}
