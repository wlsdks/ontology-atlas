import { asRecord } from '../adapter-json';
import { permissionIntent } from './permission-intent';
import type { TalkPermissionRequest } from './permission-request';

/** One stretch of text an edit would put in place of another. */
export interface ProposedChange {
  path: string | null;
  /** `null`: the agent did not say what stands there now. */
  before: string | null;
  after: string;
  /** Every place `before` stands in the file is replaced, not one. */
  isEverywhere?: true;
  /** The whole file is written, and nobody says what stands there now. */
  isWholeFile?: true;
}

export interface ProposedEdit {
  changes: readonly ProposedChange[];
  /** The request also carries an edit in a form not read here, so `changes` is not all of it. */
  saysMore: boolean;
}

/** What an edit would change, read from the arguments the tool runs with. */
export function proposedEditOf(
  { toolKind, filePath, rawInput }: Pick<TalkPermissionRequest, 'toolKind' | 'filePath' | 'rawInput'>,
): ProposedEdit {
  if (permissionIntent(toolKind) !== 'edit') return { changes: [], saysMore: false };
  const listed: unknown[] = Array.isArray(rawInput.edits) ? rawInput.edits : [];
  const replaced = [rawInput, ...listed].map((entry) => readReplacement(entry, filePath));
  const { content: written } = rawInput;
  const changes: ProposedChange[] = [
    ...replaced.filter((change) => change !== null),
    ...(typeof written === 'string' ? [{ path: filePath, before: null, after: written, isWholeFile: true as const }] : []),
  ];
  const saysMore = replaced.slice(1).includes(null)
    || (replaced[0] === null && ('old_string' in rawInput || 'new_string' in rawInput))
    || (rawInput.edits !== undefined && !Array.isArray(rawInput.edits));
  return { changes, saysMore };
}

function readReplacement(entry: unknown, path: string | null): ProposedChange | null {
  const { old_string: before, new_string: after, replace_all: everywhere } = asRecord(entry);
  if (typeof before !== 'string' || typeof after !== 'string') return null;
  return { path, before, after, ...(everywhere === true ? { isEverywhere: true } : {}) };
}
