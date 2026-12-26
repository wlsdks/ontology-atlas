/**
 * A meaning decision from the press to the record on disk, through the panel itself: the session
 * builds the receipt, the coordinator seals the record by the app's Rust rules and the store writes
 * it into a real folder. Only the commands that touch the disk are answered here.
 */
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { answerFor, bootSession, bridge, emit, replyTo, resetPanelHarness, startUserTurn, waitFor } from '@/tests/helpers/acp-chat-panel-harness';
import { captureTaskBaseline } from '@/features/acp-session';
import { parseMeaningTransition } from '@/shared/lib/meaning-transition/tauri-meaning-transition';
import { invokeMeaningTransitionThroughRust } from '@/tests/helpers/meaning-transition-through-rust';
import { askTextCommand } from '@/tests/helpers/text-commands';

const native = vi.hoisted(() => ({ answer: null as ((command: string, args: Record<string, unknown>) => Promise<unknown>) | null }));
vi.mock('@tauri-apps/api/core', () => ({
  Channel: class {},
  isTauri: () => true,
  invoke: (command: string, args: Record<string, unknown> = {}) => native.answer!(command, args),
}));

const SLUG = 'capabilities/refund';
const RECORDS = '.ontology-atlas/meaning-transitions';
const NOTE = `---
uid: 30000000-0000-4000-8000-000000000001
kind: capability
title: Refund
description: Old rule
---

Refund body
`;
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const source = {
  rootPath: '/source', sourceId: `sha256:${'d'.repeat(64)}`, kind: 'git' as const, revision: 'abc',
  fingerprint: `sha256:${'c'.repeat(64)}`, dirty: false, truncated: false, files: ['src/refund.ts'],
};

let root = '';
const notePath = () => join(root, `${SLUG}.md`);

/** What the app answers for `root`: the record's rules by Rust, the files from the folder. */
async function answer(command: string, args: Record<string, unknown>): Promise<unknown> {
  if (command.startsWith('meaning_transition_')) return invokeMeaningTransitionThroughRust(command, args);
  if (command === 'observe_meaning_transition_root') return { canonicalPath: root, device: 1, inode: 1 };
  if (command === 'inspect_project_source') return source;
  if (command === 'inspect_project_source_continuity') {
    return { ...source, scope: 'meaning-transition-continuity-v1', exclusions: { target: `${SLUG}.md`, archivePrefix: RECORDS } };
  }
  if (command === 'acp_task_baseline_capture') {
    const raw = await readFile(notePath(), 'utf8');
    return { status: 'complete', slugs: [SLUG], bytes: raw.length, meaningBasis: `meaning:sha256:${sha(raw)}`,
      documents: [{ slug: SLUG, raw, mtime: Math.floor((await stat(notePath())).mtimeMs), contentDigest: `sha256:${sha(raw)}` }] };
  }
  if (command === 'append_meaning_transition_bundle') {
    const asked = args as { recordFileName: string; recordContent: string; artifacts: { digest: string; content: string }[] };
    await mkdir(join(root, RECORDS, 'artifacts'), { recursive: true });
    const artifacts = await Promise.all(asked.artifacts.map(async ({ digest, content }) => {
      const fileName = `${digest.slice('sha256:'.length)}.artifact`;
      await writeFile(join(root, RECORDS, 'artifacts', fileName), content);
      return { digest, fileName, created: true };
    }));
    await writeFile(join(root, RECORDS, asked.recordFileName), asked.recordContent, { flag: 'wx' });
    return { recordFileName: asked.recordFileName, recordCreated: true, artifacts };
  }
  if (command === 'read_meaning_transition_record_text') return readFile(join(root, RECORDS, args.fileName as string), 'utf8');
  if (command === 'read_meaning_transition_artifact_text') {
    return readFile(join(root, RECORDS, 'artifacts', `${(args.digest as string).slice('sha256:'.length)}.artifact`), 'utf8');
  }
  return askTextCommand(command, args);
}

/** The records on disk, oldest first, read back by the app's own rules. */
async function recordsOnDisk() {
  const names = (await readdir(join(root, RECORDS)).catch(() => [])).filter((name) => name.endsWith('.md'));
  const records = await Promise.all(names.map(async (name) => parseMeaningTransition(await readFile(join(root, RECORDS, name), 'utf8'))));
  return records.sort((a, b) => a.phase.localeCompare(b.phase));
}

const update = (fields: Record<string, unknown>) => emit({ jsonrpc: '2.0', method: 'session/update', params: { update: fields } });

/** How each agent names the write: Codex states server, tool and arguments; Claude the tool's name. */
const AGENTS = {
  'codex-acp': {
    call: (args: Record<string, unknown>) => ({
      title: 'mcp.atlas-vault.patch_concept', kind: 'execute',
      rawInput: { server: 'atlas-vault', tool: 'patch_concept', arguments: args }, _meta: { is_mcp_tool_call: true },
    }),
    request: () => ({ _meta: { is_mcp_tool_approval: true }, toolCall: { toolCallId: 'write-1', title: 'patch', kind: 'execute' } }),
  },
  'claude-acp': {
    call: (args: Record<string, unknown>) => ({
      title: 'atlas-vault: patch_concept', kind: 'other', rawInput: args,
      _meta: { claudeCode: { toolName: 'mcp__atlas-vault__patch_concept' } },
    }),
    request: (args: Record<string, unknown>) => ({ toolCall: { toolCallId: 'write-1', title: 'atlas-vault: patch_concept', kind: 'other',
      rawInput: args, _meta: { claudeCode: { toolName: 'mcp__atlas-vault__patch_concept' } } } }),
  },
};

/** Runs a turn up to the open write request, accepts its meaning, and gives the write's arguments. */
async function acceptMeaning(runtimeId: keyof typeof AGENTS) {
  const documents = [{ slug: SLUG, path: `${SLUG}.md` }];
  const handle = { name: 'map', rootPath: root } as unknown as FileSystemDirectoryHandle;
  const noteHandle = { getFile: async () => {
    const bytes = await readFile(notePath());
    return { size: bytes.byteLength, lastModified: Math.floor((await stat(notePath())).mtimeMs),
      arrayBuffer: async () => Uint8Array.from(bytes).buffer };
  } } as unknown as FileSystemFileHandle;
  const context = { handle, fileHandles: new Map([[SLUG, noteHandle]]), writable: true };
  const booted = bootSession({
    runtimeId, vaultRoot: root, meaningTransitionContext: context,
    captureTaskBaseline: () => captureTaskBaseline({ vaultId: root, rootPath: root, documents, isCurrent: () => true, inspectSource: async () => source }),
  });
  if (runtimeId === 'codex-acp') {
    // Codex is moved into its read-only mode before the first request.
    await waitFor(() => expect(bridge.sent.some((message) => message.method === 'session/set_mode')).toBe(true));
    replyTo('session/set_mode', {});
  }
  await booted;
  await startUserTurn('Change refund policy');
  // An agent acts only on a request it has; the notes are read before it goes out.
  await waitFor(() => expect(bridge.sent.some((message) => message.method === 'session/prompt')).toBe(true));
  update({ sessionUpdate: 'tool_call', toolCallId: 'connect-1', title: 'mcp__atlas-vault__connection_info', kind: 'other', status: 'completed',
    rawInput: {}, rawOutput: { structuredContent: { vaultRoot: root } } });
  const args = { slug: SLUG, expected_revision: sha(NOTE).slice(0, 16), frontmatter: { description: 'New rule' } };
  const agent = AGENTS[runtimeId];
  update({ sessionUpdate: 'tool_call', toolCallId: 'write-1', status: 'pending', ...agent.call(args) });
  emit({ jsonrpc: '2.0', id: 41, method: 'session/request_permission', params: {
    sessionId: 's-1', options: [
      { kind: 'reject_once', name: 'Deny', optionId: 'reject' }, { kind: 'allow_once', name: 'Allow Once', optionId: 'allow' },
    ], ...agent.request(args),
  } });
  fireEvent.click(await screen.findByTestId('task-review-depth-details'));
  fireEvent.click(await screen.findByRole('checkbox'));
  fireEvent.click(screen.getByTestId('task-review-accept-meaning'));
  await screen.findByText('taskReview.decisionSave.saved');
  return args;
}

/** The write itself, by the rule the map's writer uses, then the agent's word that it ended. */
async function finishWrite(args: { frontmatter: { description: string } }, status: 'completed' | 'failed') {
  await waitFor(() => expect(answerFor(41)).toEqual({ outcome: 'selected', optionId: 'allow' }));
  if (status === 'completed') {
    await writeFile(notePath(), await askTextCommand<string>('vault_edit_patch_preview', {
      text: NOTE, updates: [{ key: 'description', value: args.frontmatter.description }], body: null,
    }));
  }
  act(() => update({ sessionUpdate: 'tool_call_update', toolCallId: 'write-1', status }));
}

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'atlas-meaning-')));
  await mkdir(dirname(notePath()), { recursive: true });
  await writeFile(notePath(), NOTE);
  native.answer = answer;
});
afterEach(async () => {
  await resetPanelHarness();
  await rm(root, { recursive: true, force: true });
});

describe('chat panel: a saved meaning decision keeps what became of the write', () => {
  /** Of each record: its phase, its outcome, then the write as far as it was seen. */
  const kept = async () => (await recordsOnDisk()).map((record) => [record.phase, record.outcome,
    record.rowEvidence[0]?.execution, record.rowEvidence[0]?.readback, record.acpCorrelation.executionPermission]);

  it.each([
    ['codex-acp', 'completed', 'pending', ['terminal', 'accepted_complete', 'completed', 'matched', 'allowed']],
    ['codex-acp', 'failed', 'pending', ['terminal', 'accepted_partial', 'failed', 'unknown', 'allowed']],
    ['codex-acp', 'refused', 'pending', ['terminal', 'accepted_unverified', 'not_run', 'unknown', 'rejected']],
    ['claude-acp', 'completed', 'unknown', ['terminal', 'accepted_partial', 'completed', 'matched', 'unknown']],
    ['claude-acp', 'failed', 'unknown', ['terminal', 'accepted_partial', 'failed', 'unknown', 'unknown']],
    ['claude-acp', 'refused', 'unknown', ['terminal', 'accepted_unverified', 'not_run', 'unknown', 'unknown']],
  ] as const)('%s, the write %s', async (runtimeId, end, permission, outcome) => {
    const args = await acceptMeaning(runtimeId);
    expect(await kept()).toEqual([['decision', 'accepted_unverified', 'not_run', 'unknown', permission]]);

    fireEvent.click(screen.getByTestId(end === 'refused' ? 'acp-permission-reject' : 'acp-permission-allow'));
    if (end !== 'refused') await finishWrite(args, end);

    await waitFor(async () => expect(await kept()).toEqual([['decision', 'accepted_unverified', 'not_run', 'unknown', permission], outcome]));
    expect(screen.queryByText('permission.taskReview.terminalSaveFailed')).toBeNull();
  });
});
