import type { SetupItem, SetupProblem } from '../model/harness-setup';
import type { ConfigPreview } from './config-preview';

/**
 * What a request to fix a problem names, so the agent starts where the fix is: for a missing hook
 * script, the script, the config that calls it, its event and the calling line as written; for
 * Codex's size cap, the file and the size it reads.
 */
export type FixRequest =
  | { kind: 'hook-missing'; script: string; config: string; event: string; line: string }
  | { kind: 'codex-cap'; path: string; bytes: number };

/** Null when the item holds no problem or a hook names no config. O(1). */
export function fixRequestOf(item: SetupItem, problem: SetupProblem | null, preview: ConfigPreview | null): FixRequest | null {
  if (!problem) return null;
  if (problem.kind === 'codex-cap') return { kind: 'codex-cap', path: item.path, bytes: problem.bytes };
  if (!item.namedBy) return null;
  const line = preview && preview.hit !== null ? preview.lines[preview.hit]!.trim() : item.label;
  return { kind: 'hook-missing', script: item.label, config: item.namedBy, event: item.events ?? '', line };
}
