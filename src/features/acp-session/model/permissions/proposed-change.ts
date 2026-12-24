import { asRecord } from '../adapter-json';
import { permissionIntent } from './permission-intent';
import type { AcpPermissionRequest } from './permission-request';

/** One stretch of text an edit would put in place of another. */
export interface ProposedChange {
  path: string | null;
  /** `null`: the agent did not say what stands there now, so `after` is the whole file it writes. */
  before: string | null;
  after: string;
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
    }];
  });
}

/**
 * What an edit would change. The arguments the tool runs with speak first and the diff the agent
 * drew beside them only where they say nothing, so a drawing cannot hide what is written.
 */
export function proposedChangesOf(
  { toolKind, filePath, rawInput, statedChanges = [] }: Pick<AcpPermissionRequest, 'toolKind' | 'filePath' | 'rawInput' | 'statedChanges'>,
): readonly ProposedChange[] {
  if (permissionIntent(toolKind) !== 'edit') return [];
  const replaced = (Array.isArray(rawInput.edits) ? rawInput.edits : [rawInput]).flatMap((entry) => {
    const { old_string: before, new_string: after } = asRecord(entry);
    return typeof before === 'string' && typeof after === 'string' ? [{ path: filePath, before, after }] : [];
  });
  if (replaced.length > 0) return replaced;
  const { content: written } = rawInput;
  if (typeof written === 'string') {
    const drawn = statedChanges.length === 1 && statedChanges[0]!.after === written ? statedChanges[0]! : null;
    return [{ path: filePath, before: drawn?.before ?? null, after: written }];
  }
  return statedChanges;
}
