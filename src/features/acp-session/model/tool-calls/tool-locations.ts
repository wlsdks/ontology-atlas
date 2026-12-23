import { HIDDEN_OR_CONTROL_CHARACTER } from '@/shared/lib/agent-writes/plain-vault-markdown';
import { FILES_PER_QUESTION_MAX } from '@/shared/lib/open-vault/evidence-protocol';

import { asRecord } from '../adapter-json';

/** A file a tool call says it reads or changes, as the agent wrote it: untrusted text, not a file found. */
export interface ToolLocation {
  path: string;
  /** `null` when the agent names no line. */
  line: number | null;
}

/** ACP's `locations` in the order sent; an entry that names no plain path is left out. */
export function readToolLocations(value: unknown): readonly ToolLocation[] {
  if (!Array.isArray(value)) return [];
  const locations: ToolLocation[] = [];
  for (const entry of value) {
    if (locations.length >= FILES_PER_QUESTION_MAX) break;
    const { path, line } = asRecord(entry);
    if (typeof path !== 'string' || !path.trim() || HIDDEN_OR_CONTROL_CHARACTER.test(path)) continue;
    locations.push({ path, line: typeof line === 'number' && Number.isSafeInteger(line) && line >= 0 ? line : null });
  }
  return locations;
}
