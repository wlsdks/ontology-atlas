import type { ConflictPair } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';
import type { HarnessImproveProposal, HarnessImproveState } from '@/shared/lib/harness-improve/tauri-harness-improve';
import type { HarnessConflictsRead } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';
import type { SetupFault } from '@/widgets/harness-setup';

type ReadConflicts = Extract<HarnessConflictsRead, { state: 'read' }>;

/** The one thing Start here draws large; `null` where nothing is broken and nothing is left to measure. */
export type StartHero =
  | { kind: 'connect' }
  | { kind: 'fault'; fault: SetupFault }
  | { kind: 'conflict'; read: ReadConflicts; pair: ConflictPair }
  | { kind: 'unmeasured'; running: boolean }
  | { kind: 'pattern'; proposal: HarnessImproveProposal };

/** The row whose answer the hero already gives. */
export type StartRowId = 'context' | 'guardrails' | 'checks' | 'improve' | 'conflicts' | 'versions';

export type ImproveStanding = 'unmeasured' | 'running' | 'off' | 'unsupported' | 'measured';

/** How far a repository's measuring has come, in the one word Start here needs. */
export function improveStanding({ status }: HarnessImproveState): ImproveStanding {
  if (status.kind === 'unsupported') return 'unsupported';
  if (status.checkedAtMs !== null) return 'measured';
  if (status.kind === 'off') return 'off';
  return status.kind === 'checking' || status.kind === 'paused' ? 'running' : 'unmeasured';
}

/**
 * What is broken comes before what was measured, and a broken file before a conflict, which a person
 * may have meant to settle at the merge.
 */
export function chooseStartHero({ isConnected, lacksConnection, faults, conflicts, improve }: {
  isConnected: boolean;
  /** A map that has recorded no code folder. */
  lacksConnection: boolean;
  faults: readonly SetupFault[];
  conflicts: HarnessConflictsRead | null;
  improve: HarnessImproveState | null;
}): StartHero | null {
  if (lacksConnection) return { kind: 'connect' };
  if (faults[0]) return { kind: 'fault', fault: faults[0] };
  if (!isConnected) return null;
  if (conflicts?.state === 'read') {
    const pair = conflicts.pairs.find(({ quiet }) => quiet.length === 0) ?? conflicts.pairs[0];
    if (pair) return { kind: 'conflict', read: conflicts, pair };
  }
  if (!improve) return null;
  const standing = improveStanding(improve);
  if (standing === 'unmeasured' || standing === 'running') return { kind: 'unmeasured', running: standing === 'running' };
  const [proposal] = improve.proposals;
  return standing === 'measured' && proposal ? { kind: 'pattern', proposal } : null;
}

export function rowOfHero(hero: StartHero | null): StartRowId | null {
  switch (hero?.kind) {
    case 'fault':
      return hero.fault.tab;
    case 'conflict':
      return 'conflicts';
    case 'unmeasured':
    case 'pattern':
      return 'improve';
    default:
      return null;
  }
}
