import type { useFormatter, useTranslations } from 'use-intl';

import { AGENT_TOOL_LABELS } from '@/entities/agent-files';
import type { ConflictFile, ConflictFileKind, ConflictPair, HarnessConflictsRead } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';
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

/** The sentence standing in for a file's lines, or `null` for a file that has them; `a` and `b` name the branches. */
export function fileSentence(t: ConflictsT, { a, b }: Record<SideKey, string>, file: ConflictFile): string | null {
  switch (file.kind as ConflictFileKind | 'tooLarge') {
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
 * Pairs of `previous` that no longer collide, as far as `next` shows. A row also leaves when a
 * worktree is removed, switches branch or stops in a rebase, and then nothing was compared: so both
 * branches must be named somewhere in `next`, and the pair not listed as untried. A pair with a
 * branch that now collides with the base branch, or was not compared with it, is not one either:
 * when one side is merged the collision moves there.
 */
export function settledPairs(
  previous: Extract<HarnessConflictsRead, { state: 'read' }>,
  next: Extract<HarnessConflictsRead, { state: 'read' }>,
): ConflictPair[] {
  const open = new Set([...next.pairs, ...next.untried].map((pair) => pair.id));
  const compared = new Set([
    next.base,
    ...next.pairs.flatMap((pair) => [pair.a.branch, pair.b.branch]),
    ...[...next.clean, ...next.untried].flatMap((pair) => [pair.a, pair.b]),
  ]);
  const onBase = new Set([
    ...next.pairs.filter((pair) => pair.bIsBase).map((pair) => pair.a.branch),
    ...next.untried.filter((pair) => pair.b === next.base).map((pair) => pair.a),
  ]);
  return previous.pairs.filter(
    ({ id, a, b, bIsBase }) =>
      !open.has(id) && compared.has(a.branch) && compared.has(b.branch) && (bIsBase || !(onBase.has(a.branch) || onBase.has(b.branch))),
  );
}
