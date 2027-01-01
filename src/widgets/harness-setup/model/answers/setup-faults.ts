import { CODEX_PROJECT_DOC_CAP_BYTES } from '@/entities/agent-files';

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
  | { kind: 'hook-missing'; tab: FaultTab; /** A guard that refuses all it checks, where the others stop nothing. */ refuses: boolean; hooks: readonly [MissingHook, ...MissingHook[]] }
  /** `path` is the file Codex cuts off, `files` all it reads as one, in their order. */
  | { kind: 'codex-cap'; tab: 'context'; problem: CapProblem; path: string; itemKey: string; files: readonly string[] };

/** A hook on an event no step names is no check, so it is listed and never announced. */
const TAB_OF_GROUP: Partial<Record<SetupGroupId, FaultTab>> = {
  blockingHooks: 'guardrails',
  hooks: 'checks',
  contextHooks: 'context',
};

const WORST_FIRST: readonly FaultTab[] = ['guardrails', 'checks', 'context'];

/** Codex reads the root file first, so the nested one is cut only where the root leaves it room. */
function capFault(setup: HarnessSetup, problem: CapProblem): SetupFault {
  const root = setup.items.get('file:AGENTS.md');
  const last = setup.items.get(problem.itemKey);
  const cut = root && (root.bytes ?? 0) > CODEX_PROJECT_DOC_CAP_BYTES ? root : last;
  return {
    kind: 'codex-cap',
    tab: 'context',
    problem,
    path: cut?.path ?? 'AGENTS.md',
    itemKey: cut?.key ?? problem.itemKey,
    files: [...new Set(['AGENTS.md', last?.path ?? 'AGENTS.md'])],
  };
}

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
    const here = missing.filter(({ item }) => tabOfItem.get(item.key) === tab);
    return [false, true].flatMap((refuses): SetupFault[] => {
      const [first, ...rest] = here.filter(({ item }) => (item.withoutScript === 'refused') === refuses);
      return first ? [{ kind: 'hook-missing', tab, refuses, hooks: [first, ...rest] }] : [];
    });
  });
  const cap = setup.problems.find((problem) => problem.kind === 'codex-cap');
  return cap ? [...hooks, capFault(setup, cap)] : hooks;
}
