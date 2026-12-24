import type { HostedVerdict, VaultAgentWriteInput } from '@/shared/contract/vault';
import type * as Client from '@/shared/lib/atlas-client/call';

/**
 * Answers `vault_agent_write` where no app runs. It lets through what a screen's test sends as an
 * ordinary write and decides nothing else: which requests the rule holds is tested in Rust
 * (`src-tauri/crates/agent-writes`), so a test about a held one says so with `writeRule.answer`.
 * It takes nothing from outside itself, so a browser spec can hand it to the page as source.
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

/** The page's client with this one query answered here: `vi.mock(path, async (original) => withWriteRule(await original()))`. */
export function withWriteRule(client: typeof Client): typeof Client {
  const call = async (name: string, input: unknown) => {
    if (name !== 'vault_agent_write') return (client.call as (name: string, input: unknown) => unknown)(name, input);
    const asked = input as VaultAgentWriteInput;
    writeRule.asked.push(asked);
    const value = await writeRule.answer(asked);
    return value === null
      ? { kind: 'failed', failure: { code: 'vault-root-not-granted', class: 'not-allowed', retry: { kind: 'never' } } }
      : { kind: 'ok', value };
  };
  return { ...client, call: call as typeof client.call };
}
