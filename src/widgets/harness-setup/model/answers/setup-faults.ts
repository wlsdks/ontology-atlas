import type { HarnessSetup, SetupGroupId, SetupItem, SetupProblem } from '../harness-setup';

/** The tab that lists a fault, and so the moment of an agent's work it breaks. */
export type FaultTab = 'guardrails' | 'checks' | 'context';

type HookProblem = Extract<SetupProblem, { kind: 'hook-missing' }>;
type CapProblem = Extract<SetupProblem, { kind: 'codex-cap' }>;

export interface MissingHook {
  problem: HookProblem;
  item: SetupItem;
}

export type SetupFault =
  | { kind: 'hook-missing'; tab: FaultTab; hooks: readonly [MissingHook, ...MissingHook[]] }
  | { kind: 'codex-cap'; tab: 'context'; problem: CapProblem; path: string };

const TAB_OF_GROUP: Partial<Record<SetupGroupId, FaultTab>> = {
  blockingHooks: 'guardrails',
  hooks: 'checks',
  otherHooks: 'checks',
  contextHooks: 'context',
};

const WORST_FIRST: readonly FaultTab[] = ['guardrails', 'checks', 'context'];

/**
 * What is broken in the scanned files, worst first: a guard that stops nothing, a check that never
 * runs, a session hook that never runs, then a file Codex cuts off. O(items).
 */
export function setupFaults(setup: HarnessSetup): SetupFault[] {
  const tabOfItem = new Map<string, FaultTab>();
  for (const section of setup.sections) {
    for (const group of [...section.groups, ...section.aside]) {
      const tab = TAB_OF_GROUP[group.id];
      if (tab) for (const item of group.items) tabOfItem.set(item.key, tab);
    }
  }
  const missing = setup.problems.flatMap((problem) => {
    const item = setup.items.get(problem.itemKey);
    return problem.kind === 'hook-missing' && item ? [{ problem, item }] : [];
  });
  const hooks = WORST_FIRST.flatMap((tab): SetupFault[] => {
    const [first, ...rest] = missing.filter(({ item }) => tabOfItem.get(item.key) === tab);
    return first ? [{ kind: 'hook-missing', tab, hooks: [first, ...rest] }] : [];
  });
  const cap = setup.problems.find((problem) => problem.kind === 'codex-cap');
  return cap ? [...hooks, { kind: 'codex-cap', tab: 'context', problem: cap, path: setup.items.get(cap.itemKey)?.path ?? 'AGENTS.md' }] : hooks;
}
