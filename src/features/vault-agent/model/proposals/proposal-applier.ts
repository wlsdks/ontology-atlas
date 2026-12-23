import type { AgentProposal, ProposalChange } from '../turn-view';
import {
  changesCompetencyQualification,
  SOURCE_BACKED_COMPETENCY_MESSAGE,
} from './competency-qualification-boundary';

/**
 * Applies consented diffs: preflight, exact writes, refresh. A proposal holds each file once.
 * Preflight blocks write nothing. Later failures report the confirmed saved prefix.
 */

export interface VaultWritePort {
  createDoc(slug: string, content: string): Promise<unknown>;
  saveDoc(slug: string, content: string, seen: { expectedText: string }): Promise<unknown>;
  /** The current mtime on disk. Undefined when unknown. */
  currentMtime(slug: string): number | undefined;
  refresh(): Promise<void>;
}

export type ApplyOutcome =
  | { status: 'applied'; writtenPaths: string[] }
  | { status: 'conflict'; conflictedPaths: string[] }
  /** `error` is what stopped it, `refreshError` what stopped the re-read after it, both as thrown; the screen says them in its own words. */
  | { status: 'failed'; error: unknown; writtenPaths: string[]; refreshError?: unknown };

function slugOf(path: string): string {
  return path.replace(/\.md$/, '');
}

function proposalChangesCompetencyQualification(change: ProposalChange): boolean {
  return change.files.some((file) => changesCompetencyQualification(file.before, file.after));
}

export async function applyProposal(
  proposal: AgentProposal,
  port: VaultWritePort,
): Promise<ApplyOutcome> {
  if (proposal.changes.some(proposalChangesCompetencyQualification)) {
    return { status: 'failed', error: SOURCE_BACKED_COMPETENCY_MESSAGE, writtenPaths: [] };
  }

  const conflicted: string[] = [];
  for (const change of proposal.changes) {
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

  const written: string[] = [];
  try {
    for (const write of proposal.changes.flatMap((change) => change.files)) {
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
    return { status: 'failed', error, writtenPaths: written, ...reload };
  }

  try {
    await port.refresh();
  } catch (error) {
    return { status: 'failed', error, writtenPaths: written };
  }
  return { status: 'applied', writtenPaths: written };
}
