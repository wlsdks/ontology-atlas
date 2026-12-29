import type { useFormatter, useTranslations } from 'use-intl';

import { AGENT_TOOL_LABELS } from '@/entities/agent-files';
import type { ConflictFile, ConflictPair, HarnessConflictsRead } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';
import type { AgentTool } from '@/shared/lib/work-status/tauri-work-status';

export type ConflictsT = ReturnType<typeof useTranslations<'harnessConflicts'>>;
export type HarnessT = ReturnType<typeof useTranslations<'harness'>>;

export const SIDES = ['a', 'b'] as const;
export type SideKey = (typeof SIDES)[number];
export const otherSide = (side: SideKey): SideKey => (side === 'a' ? 'b' : 'a');

/** A minified line would fill the page; past this many characters an excerpt ends it with an ellipsis. */
const LINE_CHARACTERS = 400;

export const clipLine = (line: string) => (line.length > LINE_CHARACTERS ? `${line.slice(0, LINE_CHARACTERS)}…` : line);

export const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

export function toolLabel(tool: AgentTool): string {
  return AGENT_TOOL_LABELS[tool === 'claudeCode' ? 'claude-code' : tool];
}

/** The sentence standing in for a file's lines, or `null` for a file that has them; `a` and `b` name the branches. */
export function fileSentence(t: ConflictsT, { a, b }: Record<SideKey, string>, file: ConflictFile): string | null {
  switch (file.kind) {
    case 'deletedByA':
      return t('file.deleted', { branch: a, other: b });
    case 'deletedByB':
      return t('file.deleted', { branch: b, other: a });
    case 'binary':
      return t('file.binary');
    case 'otherName':
      return t('file.otherName');
    case 'ownProgram':
      return t('file.ownProgram');
    case 'hidden':
      return t('file.hidden');
    case 'tooLarge':
      return t('file.tooLarge');
    case 'text':
      return null;
  }
}

/** When the comparison ran: the clock time, with the date once that day is over. */
export function readTime(format: ReturnType<typeof useFormatter>, atMs: number, now: Date): string {
  const at = new Date(atMs);
  const today = at.toDateString() === now.toDateString();
  return format.dateTime(at, { ...(today ? {} : { month: 'short', day: 'numeric' }), hour: 'numeric', minute: '2-digit' });
}

/**
 * How many pairs a read had to compare and how many got a verdict. `branches` is every branch with
 * commits of its own, each paired with every other and with the base branch.
 */
export function pairsCompared({ branches, untried }: Extract<HarnessConflictsRead, { state: 'read' }>): { total: number; compared: number } {
  const total = (branches * (branches + 1)) / 2;
  return { total, compared: Math.max(0, total - untried.length) };
}

/**
 * Pairs of `previous` that no longer collide, as far as `next` shows. A row also leaves when a
 * worktree is removed, switches branch or stops in a rebase, and then nothing was compared: so both
 * branches must be `next.base` or in `next.compared`, and the pair not among the untried. A collision that one side
 * took in with the base branch is told at the base branch alone, so a pair with one of its files
 * there still collides.
 */
export function settledPairs(
  previous: Extract<HarnessConflictsRead, { state: 'read' }>,
  next: Extract<HarnessConflictsRead, { state: 'read' }>,
): ConflictPair[] {
  const open = new Set([...next.pairs, ...next.untried].map((pair) => pair.id));
  const compared = new Set([next.base, ...next.compared.map((row) => row.branch)]);
  const toldAtBase = ({ a, b, files }: ConflictPair) => {
    const paths = new Set(files.map((file) => file.path));
    return next.pairs.some(
      (pair) => pair.bIsBase && [a.branch, b.branch].includes(pair.a.branch) && pair.files.some((file) => paths.has(file.path)),
    );
  };
  return previous.pairs.filter(
    (pair) => !open.has(pair.id) && compared.has(pair.a.branch) && compared.has(pair.b.branch) && (pair.bIsBase || !toldAtBase(pair)),
  );
}
