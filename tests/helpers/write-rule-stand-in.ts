import type { HostedVerdict, VaultAgentWriteInput } from '@/shared/contract/vault';

import { invokeOf, type OperationFakes } from './fake-operations';

/**
 * Answers `vault_agent_write` where no app runs. It lets through what a screen's test sends as an
 * ordinary write, and holds a removal past the fifth as the rule does. Which requests the rule holds,
 * that number included, is tested in Rust (`src-tauri/crates/agent-writes`); a test about another held
 * one says so with `writeRule.answer`.
 */
export function letsOrdinaryWritesThrough(asked: VaultAgentWriteInput): HostedVerdict {
  const prefix = `mcp__${asked.atlasServer}__`;
  if (asked.review === 'permission' && !asked.tool?.startsWith('mcp__')) {
    if (!asked.path || asked.placed !== 'in-vault' || asked.toolKind !== 'edit') return { kind: 'asks' };
    return { kind: 'applies', target: asked.organizationFits ?? asked.path.split(/[\\/]/).at(-1) ?? '', removes: null };
  }
  if (!asked.tool?.startsWith(prefix) || (asked.toolKind === 'execute' && asked.nameIs !== 'verified')) return { kind: 'asks' };
  const target = asked.tool.slice(prefix.length);
  const args = JSON.parse(asked.arguments) as { slug?: string; fromSlug?: string; confirm?: boolean };
  const removed = target === 'delete_concept' ? args.slug : target === 'merge_concepts' ? args.fromSlug : undefined;
  const removes = args.confirm === true && removed !== undefined ? removed : null;
  if (removes !== null && asked.removals.kind === 'counted' && asked.removals.soFar >= 5) return { kind: 'asks-over-budget', target, removes };
  return { kind: 'applies', target, removes };
}

export const HOLDS = (): HostedVerdict => ({ kind: 'asks' });

export const writeRule = {
  /** Null is a query that fails: a folder no longer listed, a request Rust could not read, no answer in time. */
  answer: letsOrdinaryWritesThrough as (asked: VaultAgentWriteInput) => HostedVerdict | null | Promise<HostedVerdict | null>,
  asked: [] as VaultAgentWriteInput[],
  reset() {
    this.answer = letsOrdinaryWritesThrough;
    this.asked = [];
  },
};

/** The query as Rust answers it, for `invokeOf` or `fakeOperations`. */
export const writeRuleFakes: OperationFakes = {
  vault_agent_write: async (asked) => {
    writeRule.asked.push(asked);
    return (await writeRule.answer(asked)) ?? { refused: { code: 'vault-root-not-granted', class: 'not-allowed', retry: { kind: 'never' } } };
  },
};

/** The app's bridge where a test asks nothing else: `vi.mock('@tauri-apps/api/core', async (original) => ({ ...await original(), invoke: invokeWriteRule }))`. */
export const invokeWriteRule = invokeOf(writeRuleFakes);
