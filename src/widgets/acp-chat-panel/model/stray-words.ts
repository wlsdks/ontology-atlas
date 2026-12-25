import type { HeldRequest } from '../ui/chat-panel/chat-panel-props';

/** A typed request nothing sends any more; `told` once a message said so. */
export interface UnsentWords {
  held: HeldRequest;
  told: boolean;
}

/**
 * Typed requests that were not sent and whose panel is gone, by the dock it stood in. The next panel
 * of that dock, another tool's included, puts them in its composer.
 */
const words = new Map<string, readonly UnsentWords[]>();

/** A conversation's key without its tool, so the tools of one dock share it. */
export function dockOf(key: string, runtimeId: string): string {
  const tool = `:${runtimeId}`;
  return key.endsWith(tool) ? key.slice(0, -tool.length) : key;
}

const isDockOf = (dock: string, key: string) => key === dock || key.slice(0, key.lastIndexOf(':')) === dock;

/** Whether `other` names a conversation of the dock `key` stands in, whichever tool each talks to. */
export const sameDock = (key: string, runtimeId: string, other: string) => isDockOf(dockOf(key, runtimeId), other);

export const strayWords = {
  add(key: string, runtimeId: string, unsent: readonly UnsentWords[]) {
    if (unsent.length === 0) return;
    const dock = dockOf(key, runtimeId);
    words.set(dock, [...words.get(dock) ?? [], ...unsent]);
  },
  take(key: string): readonly UnsentWords[] {
    for (const [dock, held] of words) {
      if (!isDockOf(dock, key)) continue;
      words.delete(dock);
      return held;
    }
    return [];
  },
  /** Those a composer of the dock holds now. */
  drop(key: string, inBox: readonly HeldRequest[]) {
    const [dock, held] = [...words].find(([of]) => isDockOf(of, key)) ?? [];
    if (dock === undefined || held === undefined) return;
    const left = held.filter((unsent) => !inBox.includes(unsent.held));
    if (left.length > 0) words.set(dock, left);
    else words.delete(dock);
  },
  read: (key: string): readonly UnsentWords[] | undefined => [...words].find(([dock]) => isDockOf(dock, key))?.[1],
  /** The words no message has named yet, which from here on count as told. */
  tell(): readonly HeldRequest[] {
    const untold = [...words.values()].flat().filter(({ told }) => !told);
    if (untold.length > 0) for (const [dock, unsent] of words) words.set(dock, unsent.map(({ held }) => ({ held, told: true })));
    return untold.map(({ held }) => held);
  },
  clear: () => words.clear(),
};
