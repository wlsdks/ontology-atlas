import { openLibrary, press, prompted } from '@/tests/helpers/library-page-harness';
import { screen, waitFor, within } from '@testing-library/react';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildCodexConfigToml } from '@/entities/vault-session/lib/agent-mcp-config';
import { bundledServerLaunch } from '@/shared/config/mcp/mcp-server-launch';
import { parseFrontmatter } from '@/shared/lib/vault-document/parse-frontmatter';
import { LIBRARY_VAULT_ROOT, type LibraryBridge, type LibraryRuntimeId } from '@/tests/helpers/library-bridge';

const MCP_BINARY = '/Applications/Ontology Atlas.app/Contents/MacOS/ontology-atlas-mcp';
const CODEX_CONFIG = buildCodexConfigToml('.', bundledServerLaunch(MCP_BINARY));
const SOURCE = 'sources/retention.md';
const AUDIT = 'sources/audit.md';
const ANSWER = 'wiki/answers/retention.md';
const ORIGINAL = 'Keep records for 24 days.\nThe owner must approve external communication.\n';
const REVISED = 'Keep records for 18 days, replacing the previous 24-day guidance.\nThe owner must approve external communication.\n';
const AUDIT_TEXT = 'The audit worksheet lists 24 days.\nThe worksheet review is pending.\n';
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const OLD_BODY = `## Summary\nThe recorded period is 24 days.\n\n## Facts\n- Storage guidance says 24 days. [[src:${SOURCE}#l1]]\n\n## Decisions\n\n## Open questions\n- The audit worksheet is not yet reviewed. [[src:${AUDIT}#l2]]\n\n## Not in sources\n- No signed approval was provided.\n`;
const REFRESH_BODY = `## Summary\nThe storage guidance changed to 18 days; the audit worksheet still disagrees.\n\n## Facts\n- Storage guidance now says 18 days. [[src:${SOURCE}#l1]]\n\n## Decisions\n- Human note: do not announce externally until the owner approves. [[src:${SOURCE}#l2]]\n\n## Open questions\n- The audit worksheet says 24 days while storage guidance says 18. Both accounts remain unresolved. [[src:${AUDIT}#l1]] [[src:${SOURCE}#l1]]\n\n## Not in sources\n- No signed approval was provided.\n`;
const OLD_PAGE = `---\ntitle: What is the retention policy?\ncreated_by: human\ncompiled_at: 2026-09-10T00:00:00Z\nsources: [${SOURCE}, ${AUDIT}]\nsource_hash:\n  ${SOURCE}: unmeasured\n  ${AUDIT}: unmeasured\nstatus: draft\nsummary: Retained account of the policy.\nanswer_thread: wiki/answers/retention\nanswer_observed_at: 2026-09-10T00:00:00Z\nanswer_scope_sources: [${SOURCE}, ${AUDIT}]\nanswer_source_observations:\n  ${SOURCE}: ${hash(ORIGINAL)}\n  ${AUDIT}: ${hash(AUDIT_TEXT)}\n---\n${OLD_BODY}`;
const BASE_FILES: Record<string, string> = {
  'project.md': '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Knowledge review\nslug: knowledge-review\n---\n# Knowledge review\n',
  [SOURCE]: ORIGINAL, [AUDIT]: AUDIT_TEXT, [ANSWER]: OLD_PAGE,
};

const promptText = (message: Record<string, unknown>) =>
  ((message.params as { prompt?: Array<{ text?: string }> }).prompt ?? []).map((block) => block.text ?? '').join('\n');

async function open(runtimeId: LibraryRuntimeId) {
  const files = runtimeId === 'codex-acp' ? { ...BASE_FILES, '.codex/config.toml': CODEX_CONFIG } : BASE_FILES;
  const page = await openLibrary({ files, runtimes: [runtimeId], address: '/en/library/?tab=sources' });
  await screen.findByTestId('sources-overview');
  return page;
}

function expectProviderSession(bridge: LibraryBridge, runtimeId: LibraryRuntimeId) {
  expect(bridge.named('acp_start')[0]?.args).toMatchObject({ runtimeId, cwd: LIBRARY_VAULT_ROOT });
  const params = bridge.lines('session/new')[0]?.params as Record<string, unknown>;
  expect(params.cwd).toBe(LIBRARY_VAULT_ROOT);
  if (runtimeId === 'claude-acp') {
    expect(params.mcpServers).toEqual([{ name: 'atlas-vault', command: MCP_BINARY, args: [], env: [{ name: 'OATLAS_VAULT', value: LIBRARY_VAULT_ROOT }] }]);
  } else {
    // Codex reads the folder's `.codex/config.toml` itself; a second server would run the tools twice.
    expect(params.mcpServers).toEqual([]);
    expect(bridge.text('.codex/config.toml')).toBe(CODEX_CONFIG);
    expect(bridge.lines('session/set_mode').some((line) => (line.params as { modeId?: string }).modeId === 'read-only')).toBe(true);
  }
}

afterEach(() => vi.useRealTimers());

describe('Library agent routes', () => {
  it('sends the Compile press time, not an inferred one, through the Claude route', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-11T01:02:03Z'));
    const page = await open('claude-acp');
    const clickedAt = '2026-09-11T04:05:06Z';
    vi.setSystemTime(new Date(clickedAt));
    press(await screen.findByTestId('library-progress-continue'));
    await prompted(page.bridge);
    expectProviderSession(page.bridge, 'claude-acp');
    const prompt = promptText(page.bridge.lines('session/prompt')[0]);
    expect(prompt).toContain('created_by: agent:claude-acp');
    expect(prompt).toContain('`read_source`');
    expect(prompt).not.toContain('`propose_wiki_page`');
    expect(prompt).not.toContain('A page that fits the contract is written at once');
    const stamps = [...prompt.matchAll(/compiled_at:\s*(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)/g)].map((match) => match[1]);
    expect(stamps).toContain(clickedAt);
    expect(stamps).not.toContain('2026-09-11T01:02:03Z');
    expect(page.bridge.text(ANSWER)).toBe(OLD_PAGE);
    expect(page.bridge.writes).toEqual([]);
  });

  it('refreshes a retained answer through the Codex route read-only, writing only after the confirmation', async () => {
    const page = await open('codex-acp');
    press(await screen.findByTestId('library-questions-open'));
    await waitFor(() => expect(screen.getByTestId('answer-evidence-state')).toHaveAttribute('data-state', 'unchanged'));
    page.bridge.write(SOURCE, REVISED);
    await waitFor(() => expect(screen.getByTestId('answer-evidence-state')).toHaveAttribute('data-state', 'changed'));
    press(screen.getByTestId('answer-refresh-start'));
    await prompted(page.bridge);
    const prompt = promptText(page.bridge.lines('session/prompt')[0]);
    expect(prompt).toContain('Refresh one retained answer as a proposal.');
    expect(prompt).toContain('Do not write, edit or delete any file.');
    expectProviderSession(page.bridge, 'codex-acp');

    page.bridge.agent.answer(REFRESH_BODY);
    press(await screen.findByTestId('answer-review-open'));
    const after = within(await screen.findByTestId('answer-comparison')).getByTestId('answer-comparison-after');
    for (const heading of ['Summary', 'Facts', 'Decisions', 'Open questions', 'Not in sources', 'Both accounts remain unresolved']) expect(after).toHaveTextContent(heading);
    expect(page.bridge.writes.map((write) => write.path)).toEqual([SOURCE]);

    press(screen.getByTestId('answer-revision-save'));
    await waitFor(() => expect(screen.queryByTestId('answer-comparison')).toBeNull());
    const nextPath = page.bridge.writes[1]?.path;
    expect(nextPath).toMatch(/^wiki\/answers\//);
    expect(page.bridge.writes).toHaveLength(2);
    expect(page.bridge.text(ANSWER)).toBe(OLD_PAGE);
    expect(parseFrontmatter(page.bridge.text(nextPath)!).frontmatter.answer_previous).toBe('wiki/answers/retention');
  });
});
