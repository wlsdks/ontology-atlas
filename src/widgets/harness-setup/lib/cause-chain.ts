import type { SetupItem } from '../model/harness-setup';

/**
 * How a hook reaches its script: the event that fires it, the config that names it, the script it
 * calls. Only a script the disk lacks breaks the last link; the chain draws that link dashed. A
 * command that runs no script inside the repository (a plain command, an absolute path, a path
 * through `..`) is never read, so its last link is `unchecked`, drawn dotted and neutral.
 */
export type CauseRole = 'when' | 'calledBy' | 'file';

export interface CauseNode {
  role: CauseRole;
  value: string;
  /** The node the broken link points at. */
  broken: boolean;
}

export type CauseLink = 'whole' | 'broken' | 'unchecked';

export interface CauseChain {
  nodes: readonly [CauseNode, CauseNode, CauseNode];
  /** `when` to `calledBy`, then `calledBy` to `file`. */
  links: readonly [CauseLink, CauseLink];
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
    links: ['whole', broken ? 'broken' : item.hookStatus === 'unresolved' ? 'unchecked' : 'whole'],
  };
}
