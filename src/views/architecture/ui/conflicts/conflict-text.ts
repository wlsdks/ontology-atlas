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

export function toolLabel(tool: AgentTool): string {
  return AGENT_TOOL_LABELS[tool === 'claudeCode' ? 'claude-code' : tool];
}

/** The sentence standing in for a file's lines, or `null` for a file that has them. */
export function fileSentence(t: ConflictsT, pair: ConflictPair, file: ConflictFile): string | null {
  const [a, b] = [pair.a.branch, pair.b.branch];
  switch (file.kind) {
    case 'deletedByA':
      return t('file.deleted', { branch: a, other: b });
    case 'deletedByB':
      return t('file.deleted', { branch: b, other: a });
    case 'binary':
      return t('file.binary');
    case 'ownProgram':
      return t('file.ownProgram');
    case 'hidden':
      return t('file.hidden');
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
 * Pairs of `previous` that `next` says no longer collide. A pair that left the list only because it
 * was not compared is not one. Neither is a pair with a branch that now collides with the base
 * branch, or was not compared with it: when one side is merged the collision moves there.
 */
export function settledPairs(
  previous: Extract<HarnessConflictsRead, { state: 'read' }>,
  next: Extract<HarnessConflictsRead, { state: 'read' }>,
): ConflictPair[] {
  const open = new Set([...next.pairs, ...next.untried].map((pair) => pair.id));
  const onBase = new Set([
    ...next.pairs.filter((pair) => pair.bIsBase).map((pair) => pair.a.branch),
    ...next.untried.filter((pair) => pair.b === next.base).map((pair) => pair.a),
  ]);
  return previous.pairs.filter((pair) => !open.has(pair.id) && (pair.bIsBase || !(onBase.has(pair.a.branch) || onBase.has(pair.b.branch))));
}
