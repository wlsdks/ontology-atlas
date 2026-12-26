import type { AgentRequestVerdictInput, HostedVerdict, KeptAllow, RequestInSession } from '@/shared/contract/acp';

import { atlasToolMode } from '../../src/features/acp-session/model/permissions/atlas-tool-policy';
import { invokeOf, type OperationFakes } from './fake-operations';

/** Where the session of a test holds the files a request names; Rust reads it from the disk. */
export type PlacedFiles = 'in-vault' | 'hidden-in-vault' | 'code-folder' | 'fix-worktree' | 'elsewhere';

const LOOKS = ['read', 'search'];

/** A request of a chat, beside what is asked of every request. */
export type AskedInSession = RequestInSession & Omit<AgentRequestVerdictInput, 'request'>;

/**
 * Answers `agent_request_verdict` where no app runs. It lets through what a screen's test sends as an
 * ordinary read or write, and holds a removal past the fifth as the rule does. Which requests the rule holds,
 * that number included, is tested in Rust (`src-tauri/crates/turn-judge`); a test about another held
 * one says so with `writeRule.answer`.
 */
export function letsOrdinaryRequestsThrough(asked: AskedInSession): HostedVerdict {
  const prefix = `mcp__${asked.atlasServer}__`;
  const { placed } = writeRule;
  const { file_path: path, rootPath } = JSON.parse(asked.arguments) as { file_path?: string; rootPath?: string };
  if (asked.review === 'permission' && !asked.tool?.startsWith('mcp__')) {
    if (LOOKS.includes(asked.toolKind ?? '') && placed !== 'elsewhere') return { kind: 'reads', place: placed === 'code-folder' ? 'code-folder' : 'open-folder' };
    if (asked.toolKind !== 'edit' || !path) return { kind: 'asks' };
    const target = path.split(/[\\/]/).at(-1) ?? '';
    if (placed === 'fix-worktree') return { kind: 'edits-fix', target };
    return placed === 'in-vault' ? { kind: 'applies', target: asked.organizationFits ?? target, removes: null } : { kind: 'asks' };
  }
  if (!asked.tool?.startsWith(prefix) || (asked.toolKind === 'execute' && asked.nameIs !== 'verified')) return { kind: 'asks' };
  // A folder named by its whole path is read by what a write needs: that it is one the person opened.
  const namesAFolder = placed === 'elsewhere' && rootPath?.startsWith('/') === true;
  if (atlasToolMode(asked.tool, asked.atlasServer ?? '') === 'read' && !namesAFolder) return { kind: 'reads', place: 'open-folder' };
  const target = asked.tool.slice(prefix.length);
  const args = JSON.parse(asked.arguments) as { slug?: string; fromSlug?: string; confirm?: boolean };
  const removed = target === 'delete_concept' ? args.slug : target === 'merge_concepts' ? args.fromSlug : undefined;
  const removes = args.confirm === true && removed !== undefined ? removed : null;
  if (removes !== null && asked.removals.kind === 'counted' && asked.removals.soFar >= 5) return { kind: 'asks-over-budget', target, removes };
  return { kind: 'applies', target, removes };
}

export const HOLDS = (): HostedVerdict => ({ kind: 'asks' });

export const writeRule = {
  placed: 'in-vault' as PlacedFiles,
  /** Null is a query that fails: a folder no longer listed, a request Rust could not read, no answer in time. */
  answer: letsOrdinaryRequestsThrough as (asked: AskedInSession) => HostedVerdict | null | Promise<HostedVerdict | null>,
  asked: [] as AskedInSession[],
  /** What Rust finds in the files where a program keeps an allow given for good; null is a query that fails. */
  keptAllow: 'none' as KeptAllow | null | Promise<KeptAllow>,
  reset() {
    this.placed = 'in-vault';
    this.answer = letsOrdinaryRequestsThrough;
    this.asked = [];
    this.keptAllow = 'none';
  },
};

/** The queries as Rust answers them, for `invokeOf` or `fakeOperations`. */
export const writeRuleFakes: OperationFakes = {
  agent_request_verdict: async ({ request, ...ofEvery }) => {
    if (request.kind !== 'in-session') return HOLDS();
    const asked = { ...request.request, ...ofEvery };
    writeRule.asked.push(asked);
    return (await writeRule.answer(asked)) ?? { refused: { code: 'vault-root-not-granted', class: 'not-allowed', retry: { kind: 'never' } } };
  },
  agent_kept_allow: async () => (await writeRule.keptAllow) ?? { refused: { code: 'deadline-passed', class: 'not-now', retry: { kind: 'ask' } } },
};

/** The app's bridge where a test asks nothing else: `vi.mock('@tauri-apps/api/core', async (original) => ({ ...await original(), invoke: invokeWriteRule }))`. */
export const invokeWriteRule = invokeOf(writeRuleFakes);
