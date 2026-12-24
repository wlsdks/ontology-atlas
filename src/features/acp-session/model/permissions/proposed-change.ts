import { asRecord } from '../adapter-json';
import { permissionIntent } from './permission-intent';
import type { AcpPermissionRequest } from './permission-request';

/** One stretch of text an edit would put in place of another. */
export interface ProposedChange {
  path: string | null;
  /** `null`: the agent did not say what stands there now. */
  before: string | null;
  after: string;
  /** Every place `before` stands in the file is replaced, not one. */
  isEverywhere?: true;
  /** The whole file is written; `before` is what the agent says stands there, checked by nobody. */
  isWholeFile?: true;
}

export interface ProposedEdit {
  changes: readonly ProposedChange[];
  /** The request also carries an edit in a form not read here, so `changes` is not all of it. */
  saysMore: boolean;
}

/** The diffs a request carries for a person to read, in ACP's own shape. */
export function readStatedChanges(toolCall: Record<string, unknown>): ProposedChange[] {
  const content: unknown[] = Array.isArray(toolCall.content) ? toolCall.content : [];
  return content.flatMap((entry) => {
    const { type, path, oldText, newText } = asRecord(entry);
    if (type !== 'diff' || typeof newText !== 'string') return [];
    return [{
      path: typeof path === 'string' ? path : null,
      before: typeof oldText === 'string' ? oldText : null,
      after: newText,
      ...(typeof oldText === 'string' ? {} : { isWholeFile: true as const }),
    }];
  });
}

/**
 * What an edit would change. The arguments the tool runs with speak first and the diff the agent
 * drew beside them only where they say nothing, so a drawing cannot hide what is written.
 */
export function proposedEditOf(
  { toolKind, filePath, rawInput, statedChanges = [] }: Pick<AcpPermissionRequest, 'toolKind' | 'filePath' | 'rawInput' | 'statedChanges'>,
): ProposedEdit {
  if (permissionIntent(toolKind) !== 'edit') return { changes: [], saysMore: false };
  const listed: unknown[] = Array.isArray(rawInput.edits) ? rawInput.edits : [];
  const replaced = [rawInput, ...listed].map((entry) => readReplacement(entry, filePath));
  const { content: written } = rawInput;
  const argued: ProposedChange[] = [
    ...replaced.filter((change) => change !== null),
    ...(typeof written === 'string' ? [{ path: filePath, before: drawnBefore(statedChanges, written), after: written, isWholeFile: true as const }] : []),
  ];
  const saysMore = replaced.slice(1).includes(null)
    || (replaced[0] === null && ('old_string' in rawInput || 'new_string' in rawInput))
    || (rawInput.edits !== undefined && !Array.isArray(rawInput.edits));
  return { changes: argued.length > 0 || saysMore ? argued : statedChanges, saysMore };
}

function readReplacement(entry: unknown, path: string | null): ProposedChange | null {
  const { old_string: before, new_string: after, replace_all: everywhere } = asRecord(entry);
  if (typeof before !== 'string' || typeof after !== 'string') return null;
  return { path, before, after, ...(everywhere === true ? { isEverywhere: true } : {}) };
}

function drawnBefore(drawn: readonly ProposedChange[], written: string): string | null {
  return drawn.length === 1 && drawn[0]!.after === written ? drawn[0]!.before : null;
}
