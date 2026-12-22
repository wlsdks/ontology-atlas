import type { HeldRequest } from '../ui/chat-panel/chat-panel-props';

/**
 * Typed requests whose panel went before sending them, by the dock it stood in. The next panel of
 * that dock, another tool's included, puts them in its composer.
 */
const words = new Map<string, readonly HeldRequest[]>();

/** A conversation's key without its tool, so the tools of one dock share it. */
function dockOf(key: string, runtimeId: string): string {
  const tool = `:${runtimeId}`;
  return key.endsWith(tool) ? key.slice(0, -tool.length) : key;
}

const isDockOf = (dock: string, key: string) => key === dock || key.slice(0, key.lastIndexOf(':')) === dock;

export const strayWords = {
  add(key: string, runtimeId: string, held: readonly HeldRequest[]) {
    if (held.length === 0) return;
    const dock = dockOf(key, runtimeId);
    words.set(dock, [...words.get(dock) ?? [], ...held]);
  },
  take(key: string): readonly HeldRequest[] {
    for (const [dock, held] of words) {
      if (!isDockOf(dock, key)) continue;
      words.delete(dock);
      return held;
    }
    return [];
  },
  clear: () => words.clear(),
};
