/** One press maps the rest of the code: request after request over the talk, in one conversation each. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { inTalk, newClaude, resetPanel, say, stands, userRows, waitFor } from '@/tests/helpers/panel-over-talk';
import { workRuns } from '@/features/work-run';
import { folderHolder } from '@/shared/lib/agent-chat/folder-holds';

import { keptPanels } from '../model/kept-panels';
import { AgentTalkPanel } from './AgentTalkPanel';
import { AgentTalkPanelKeeper } from './AgentTalkPanelKeeper';

/** The project note's line as the agent leaves it on disk, read at each request's end. */
const vault = vi.hoisted(() => ({ uncovered: 96 }));
const notMapped = () => ({ remaining: 3, total: 9, abilitiesUncovered: vault.uncovered, abilitiesTotal: 120 });

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});
vi.mock('@/shared/lib/open-vault/tauri-open-vault-validation', () => ({
  askValidation: async (_at: unknown, { slugs }: { slugs: string[] }) => ({ type: 'notMapped', notes: slugs.map((slug) => ({ slug, read: true, areas: notMapped() })) }),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-map-analysis-record', async (original) => ({
  ...(await original<typeof import('@/shared/lib/vault-folder/native-vault/tauri-map-analysis-record')>()),
  widestMappedShare: (await import('@/tests/helpers/mapped-share-program')).askWidestMappedShare,
}));
const ASK = (ask: (at: unknown) => Promise<unknown>) => ask({ openId: 1, revision: 1 });
const GRANTED = { root: { rootPath: '/vault' }, fileHandles: new Map() };
vi.mock('@/entities/vault-session', async (original) => {
  const readVault = () => ({ manifest: { docs: [{ slug: 'project', path: 'project.md', frontmatter: { kind: 'project' }, notMappedAreas: notMapped() }] } });
  return {
    ...(await original<typeof import('@/entities/vault-session')>()),
    useGrantedVaultFiles: () => GRANTED, useAskOpenFolder: () => ASK, heldFolderOf: () => ({ identity: { openId: 1, revision: 1 } }),
    useOpenFolderManifest: () => readVault().manifest, useLocalVault: readVault, useLocalVaultState: readVault, useLocalVaultActions: readVault,
  };
});

const MAP = 'map:/vault:claude-acp';
async function mapConversation() {
  const claude = newClaude();
  render(<><AgentTalkPanelKeeper /><AgentTalkPanel resumeLatest={false} keepKey={MAP} runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" /></>);
  await stands('ready');
  return claude;
}
const row = () => screen.queryByTestId('mapping-run-row');

afterEach(async () => {
  await resetPanel();
  act(() => workRuns.reset());
  vault.uncovered = 96;
});

it('goes on by itself, busy and with the folder held also between two requests, until it is stopped', async () => {
  const claude = await mapConversation();
  const seen: boolean[] = [];
  const stopWatching = keptPanels.subscribe(() => seen.push(keptPanels.read()[0]?.busy === true));
  fireEvent.click(await screen.findByTestId('mapping-run-action'));
  await waitFor(() => expect(claude.asked).toHaveLength(1));
  expect(claude.asked[0]).toContain('suggest.mapArea.prompt');
  await waitFor(() => expect(userRows()).toEqual(['suggest.mapArea.line:{"part":1}']));
  expect(folderHolder('library:/vault:claude-acp', '/vault')).not.toBeNull();
  seen.length = 0;

  vault.uncovered = 72;
  let goesOn = () => {};
  claude.hold(() => new Promise((resolve) => { goesOn = () => resolve(true); }));
  await inTalk(() => claude.finish());
  await waitFor(() => expect(claude.asksToOpen).toBe(2));
  expect(keptPanels.read()[0]).toMatchObject({ key: MAP, busy: true, outlives: true, readOnly: false });
  expect(folderHolder('library:/vault:claude-acp', '/vault')).not.toBeNull();
  expect(seen, 'it was free for a moment').not.toContain(false);
  await inTalk(() => goesOn());
  await waitFor(() => expect(claude.asked).toHaveLength(2));
  expect(claude.asked[1]).toContain('"mapped":48');
  stopWatching();

  act(() => workRuns.stopRun('mapping:/vault'));
  await waitFor(() => expect(row()).toHaveAttribute('data-mapping-state', 'stopped'));
  await waitFor(() => expect(keptPanels.read()[0]?.busy).toBe(false));
  expect(claude.talk.did.stopped).toHaveLength(1);
  expect(folderHolder('library:/vault:claude-acp', '/vault')).toBeNull();
  expect(claude.asked).toHaveLength(2);
});

it('lets the person\'s own request use their apps, and none of its own', async () => {
  const claude = await mapConversation();
  await say(claude, 'Open the calendar.');
  await inTalk(() => claude.finish());
  fireEvent.click(await screen.findByTestId('mapping-run-action'));
  await waitFor(() => expect(claude.asked).toHaveLength(2));
  const { opened, sent } = claude.talk.did;
  expect([...opened, ...sent].map(({ handFor }) => handFor)).toEqual(['person', null]);
  expect(opened[0]?.mayHaveHand).toBe(true);
  act(() => workRuns.stopRun('mapping:/vault'));
});

it('gives its place to a permission card where no run goes on, and stands again once that is answered', async () => {
  const claude = await mapConversation();
  expect(await screen.findByTestId('mapping-run-row')).toBeInTheDocument();
  await say(claude, 'Tidy up.');
  expect(row()).not.toBeNull();
  await inTalk(() => claude.talk.ask('a', { kind: 'command', command: 'rm -rf build', description: null, inBackground: false, limitMs: null, others: [] }));
  const reject = await screen.findByTestId('talk-permission-reject');
  expect(row()).toBeNull();
  fireEvent.click(reject);
  expect(await screen.findByTestId('mapping-run-row')).toBeInTheDocument();
});
