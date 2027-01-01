import type { TalkEvent } from '@/features/agent-talk';

import { toolPathInFolder } from '@/widgets/agent-talk-panel';

/**
 * The sent sources a read-the-sources turn shows it read, for the read log. Only a turn that
 * completed logs anything; a source that was sent and that no completed read names stays unread,
 * so the next press offers it again.
 */
export function sourcesReadInTurn(
  end: { outcome: 'completed' | 'cancelled' | 'failed'; events: readonly TalkEvent[] },
  sent: readonly string[],
  vaultRoot: string,
): string[] {
  if (end.outcome !== 'completed') return [];
  if (isAWriteLeftUndone(end.events, vaultRoot)) return [];
  const read = new Set<string>();
  for (const event of end.events) {
    if (event.kind !== 'tool' || event.status !== 'completed' || event.toolKind.trim().toLowerCase() !== 'read') continue;
    const path = toolPathInFolder(event.rawInput, vaultRoot);
    if (path) read.add(path);
  }
  return sent.filter((source) => read.has(source.normalize('NFC')));
}

/**
 * Whether a file the turn would have written stands without it, as after the person refused it: what the
 * sources said may be nowhere then, so none of them counts as read.
 */
function isAWriteLeftUndone(events: readonly TalkEvent[], vaultRoot: string): boolean {
  const lastOf = new Map<string, string>();
  for (const event of events) {
    if (event.kind !== 'tool' || event.toolKind.trim().toLowerCase() !== 'edit') continue;
    lastOf.set(toolPathInFolder(event.rawInput, vaultRoot) ?? event.id, event.status);
  }
  return [...lastOf.values()].includes('failed');
}
