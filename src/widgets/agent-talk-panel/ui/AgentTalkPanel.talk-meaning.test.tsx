/**
 * A meaning decision over the talk, from the press to the record on disk: the session builds the
 * receipt, the coordinator seals the record by the app's Rust rules and the store writes it into a
 * real folder. Only the commands that touch the disk are answered here.
 */
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { inTalk, resetPanel, waitFor, working } from '@/tests/helpers/panel-over-talk';
import { captureTaskBaseline } from '@/features/agent-talk';
import type { KeptDetail } from '@/shared/contract/task-asks';
import { did } from '@/shared/lib/agent-chat/talk/talk.fixture';
import { parseMeaningTransition } from '@/shared/lib/meaning-transition/tauri-meaning-transition';
import { invokeMeaningTransitionThroughRust } from '@/tests/helpers/meaning-transition-through-rust';
import { askTextCommand } from '@/tests/helpers/text-commands';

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

const atlasCall = (tool: string, args: Record<string, unknown>, returned: string | null = null): KeptDetail => ({
  given: { kind: 'tool', name: `mcp__atlas-vault__${tool}`, fields: Object.entries(args).map(([name, value]) => ({ name, value: typeof value === 'string' ? value : JSON.stringify(value) })) },
  returned: returned === null ? null : { text: returned, shows: { kind: 'all' } },
});
const atlasStep = (tool: string) => ({ tool: `mcp__atlas-vault__${tool}`, isAtlas: true, does: 'other' as const });

/** Runs a turn up to the open write request, and accepts its meaning. */
async function acceptMeaning() {
  const documents = [{ slug: SLUG, path: `${SLUG}.md` }];
  const handle = { name: 'map', rootPath: root } as unknown as FileSystemDirectoryHandle;
  const noteHandle = { getFile: async () => {
    const bytes = await readFile(notePath());
    return { size: bytes.byteLength, lastModified: Math.floor((await stat(notePath())).mtimeMs), arrayBuffer: async () => Uint8Array.from(bytes).buffer };
  } } as unknown as FileSystemFileHandle;
  const { talk } = await working('Change refund policy', {
    vaultRoot: root, meaningTransitionContext: { handle, fileHandles: new Map([[SLUG, noteHandle]]), writable: true },
    captureTaskBaseline: () => captureTaskBaseline({ vaultId: root, rootPath: root, documents, isCurrent: () => true, inspectSource: async () => source }),
  });
  const args = { slug: SLUG, expected_revision: sha(NOTE).slice(0, 16), frontmatter: { description: 'New rule' } };
  talk.next.step.set('connect', atlasCall('connection_info', {}, JSON.stringify({ vaultRoot: root })));
  const write = atlasCall('patch_concept', args);
  talk.next.step.set('write', write);
  await inTalk(() => {
    talk.add('connect', did(atlasStep('connection_info')));
    talk.add('write', did(atlasStep('patch_concept'), 'runs'));
    talk.ask('a', write.given!, { isAtlas: true, step: 'write' });
  });
  fireEvent.click(await screen.findByTestId('task-review-depth-details'));
  fireEvent.click(await screen.findByRole('checkbox'));
  fireEvent.click(screen.getByTestId('task-review-accept-meaning'));
  await screen.findByText('taskReview.decisionSave.saved');
  return talk;
}

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'atlas-meaning-')));
  await mkdir(dirname(notePath()), { recursive: true });
  await writeFile(notePath(), NOTE);
  vi.stubGlobal('isTauri', true);
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke: answer, unregisterCallback: () => {} });
});
afterEach(async () => {
  await resetPanel();
  vi.unstubAllGlobals();
  await rm(root, { recursive: true, force: true });
});

/** Of each record: its phase, its outcome, then the write as far as it was seen. */
const kept = async () => (await recordsOnDisk()).map((record) => [record.phase, record.outcome, record.rowEvidence[0]?.execution, record.rowEvidence[0]?.readback, record.acpCorrelation.executionPermission]);

it.each([
  ['done', ['terminal', 'accepted_partial', 'completed', 'matched', 'unknown']],
  ['failed', ['terminal', 'accepted_partial', 'failed', 'unknown', 'unknown']],
  ['refused', ['terminal', 'accepted_unverified', 'not_run', 'unknown', 'unknown']],
] as const)('keeps a saved meaning decision, and what became of its write: %s', async (state, outcome) => {
  const talk = await acceptMeaning();
  const decision = ['decision', 'accepted_unverified', 'not_run', 'unknown', 'unknown'];
  expect(await kept()).toEqual([decision]);
  fireEvent.click(screen.getByTestId(state === 'refused' ? 'talk-permission-reject' : 'talk-permission-allow'));
  await waitFor(() => expect(talk.answersTo('a')).toEqual([state === 'refused' ? 'refuse' : 'allow-once']));
  if (state === 'done') await writeFile(notePath(), await askTextCommand<string>('vault_edit_patch_preview', { text: NOTE, updates: [{ key: 'description', value: 'New rule' }], body: null }));
  await inTalk(() => talk.tell({ kind: 'step-became', id: 'write', state, startedAt: null, endedAt: null, returned: 'nothing' }));
  await waitFor(async () => expect(await kept()).toEqual([decision, outcome]));
  expect(screen.queryByText('permission.taskReview.terminalSaveFailed')).toBeNull();
});
