import type { SetupItem } from '../model/harness-setup';

/**
 * How a hook reaches its script: the event that fires it, the config that names it, the script it
 * calls. Only a script the disk lacks breaks the last link; the chain draws that link dashed.
 */
export type CauseRole = 'when' | 'calledBy' | 'file';

export interface CauseNode {
  role: CauseRole;
  value: string;
  /** The node the broken link points at. */
  broken: boolean;
}

export interface CauseChain {
  nodes: readonly [CauseNode, CauseNode, CauseNode];
  /** Index of the broken link: 0 joins `when` to `calledBy`, 1 joins `calledBy` to `file`. */
  brokenLink: 0 | 1 | null;
}

type ChainedItem = Pick<SetupItem, 'label' | 'events' | 'namedBy' | 'hookStatus'>;

/** `null` for anything a config does not call on an event (files, scripts, permission rules). O(1). */
export function causeChain(item: ChainedItem): CauseChain | null {
  if (!item.events || !item.namedBy) return null;
  const broken = item.hookStatus === 'missing';
  return {
    nodes: [
      { role: 'when', value: item.events, broken: false },
      { role: 'calledBy', value: item.namedBy, broken: false },
      { role: 'file', value: item.label, broken },
    ],
    brokenLink: broken ? 1 : null,
  };
}
