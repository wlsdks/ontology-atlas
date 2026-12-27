import { openLibrary, press, prompted } from '@/tests/helpers/library-page-harness';
import { screen, waitFor } from '@testing-library/react';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildCodexConfigToml } from '@/entities/vault-session/lib/agent-mcp-config';
import { bundledServerLaunch } from '@/shared/config/mcp/mcp-server-launch';
import en from '@/messages/en.json';
import { noteTextThroughRust } from '@/tests/helpers/text-commands';
import type { LibraryBridge, LibraryRuntimeId } from '@/tests/helpers/library-bridge';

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

async function open(runtimeId: LibraryRuntimeId) {
  const files = runtimeId === 'codex-acp' ? { ...BASE_FILES, '.codex/config.toml': CODEX_CONFIG } : BASE_FILES;
  const page = await openLibrary({ files, runtimes: [runtimeId], address: '/en/library/?tab=sources' });
  await screen.findByTestId('sources-overview');
  return page;
}

function expectMapTools(bridge: LibraryBridge) {
  const { program, folder, servers } = bridge.agent.startedWith!;
  expect(program).toBe('claude-code');
  expect(folder).toBe(bridge.root);
  expect(servers).toEqual([{ name: 'atlas-vault', command: MCP_BINARY, args: [], env: [{ name: 'OATLAS_VAULT', value: bridge.root }] }]);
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
    expectMapTools(page.bridge);
    const prompt = page.bridge.requests[0]!;
    expect(prompt).toContain('created_by: agent:claude-acp');
    expect(prompt).toContain('`read_source`');
    expect(prompt).not.toContain('`propose_wiki_page`');
    const stamps = [...prompt.matchAll(/compiled_at:\s*(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)/g)].map((match) => match[1]);
    expect(stamps).toContain(clickedAt);
    expect(stamps).not.toContain('2026-09-11T01:02:03Z');
    expect(page.bridge.text(ANSWER)).toBe(OLD_PAGE);
    expect(page.bridge.writes).toEqual([]);
  });

  it('says that Codex cannot refresh an answer here, and sends and writes nothing', async () => {
    const page = await open('codex-acp');
    press(await screen.findByTestId('library-questions-open'));
    await screen.findByTestId('retained-answer-footer');
    page.bridge.write(SOURCE, REVISED);
    press(await screen.findByTestId('answer-refresh-start'));
    expect(await screen.findByTestId('acp-chat-error')).toHaveTextContent(en.acpChat.talk.notBegun['needs-claude-code']);
    expect(page.bridge.claude.asksToOpen).toBe(0);
    expect(page.bridge.writes.map((write) => write.path)).toEqual([SOURCE]);
    expect(page.bridge.text(ANSWER)).toBe(OLD_PAGE);
  });

  it('refreshes a retained answer with Claude Code, writing only after the confirmation', async () => {
    const page = await open('claude-acp');
    press(await screen.findByTestId('library-questions-open'));
    await screen.findByTestId('retained-answer-footer');
    page.bridge.write(SOURCE, REVISED);
    press(await screen.findByTestId('answer-refresh-start'));
    await prompted(page.bridge);
    expect(page.bridge.requests[0]!).toContain('Refresh one retained answer as a proposal.');
    expect(page.bridge.agent.startedWith!.limit).toBe('asks-each-write');

    page.bridge.agent.answer(REFRESH_BODY);
    const use = await screen.findByTestId('answer-use-new');
    const after = screen.getByTestId('library-reader');
    await waitFor(() => expect(after).toHaveTextContent('Both accounts remain unresolved'));
    for (const heading of ['Facts', 'Decisions', 'Questions to resolve', 'Content not found in sources']) expect(after).toHaveTextContent(heading);
    expect(page.bridge.writes.map((write) => write.path)).toEqual([SOURCE]);

    press(use);
    await waitFor(() => expect(page.bridge.writes).toHaveLength(2));
    const nextPath = page.bridge.writes[1]?.path;
    expect(nextPath).toMatch(/^wiki\/answers\//);
    expect(page.bridge.writes).toHaveLength(2);
    expect(page.bridge.text(ANSWER)).toBe(OLD_PAGE);
    expect((await noteTextThroughRust(page.bridge.text(nextPath)!)).frontmatter.answer_previous).toBe('wiki/answers/retention');
  });
});
