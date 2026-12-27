import { afterEach, describe, expect, it, vi } from 'vitest';

import { createVaultRoundLedger } from '@/entities/library-round/model/round-ledger';
import { createVaultFileRoundStore } from '@/entities/library-round/model/round-store';
import { writeVaultStarter } from '@/entities/vault-session/model/local-vault/vault-starter';
import { appendWikiLog } from '@/features/library/lib/wiki/wiki-log';
import { createWikiFile, deleteWikiFile, keepCopy, replaceWikiFile } from '@/features/library/lib/wiki/write-wiki-file';
import { writeBlockToDirectory } from '@/features/ontology-blocks/model/block-fsa';
import { moveConceptDocuments, restoreConceptDocuments } from '@/features/ontology-reset/model/move-concept-documents';
import { createVaultFileConnectorStore } from '@/shared/lib/connectors/connector-store';
import { createVaultAgentWorkReceiptStore } from '@/shared/lib/meaning-transition/agent-work-receipt';
import { createFile, openToChange, removeFile, replaceFile, versionOf } from '@/shared/lib/vault-folder/checked-save';

import { type AppDisk, openAppDisk } from '../../helpers/app-disk';

/**
 * Every writer of the page, on generated notes, while another program changes one of its files right
 * before each command the page sends. No line anybody wrote may go, unless the edit was asked to
 * change it. The app's own saves and the MCP tools have the same test in Rust
 * (`src-tauri/crates/vault-screens/src/open_vault/edit/meanwhile_tests.rs`, `mcp-server/tests/meanwhile_writes.rs`).
 */

/** SplitMix32: the same notes for the same seed. */
function wordsFrom(seed: number) {
  let state = seed;
  const below = (count: number) => {
    state = (state + 0x9e3779b9) | 0;
    let mixed = state ^ (state >>> 16);
    mixed = Math.imul(mixed, 0x21f0aaad);
    mixed ^= mixed >>> 15;
    mixed = Math.imul(mixed, 0x735a2d97);
    return ((mixed ^ (mixed >>> 15)) >>> 0) % count;
  };
  return { below, word: () => `w${below(2 ** 32).toString(16)}` };
}
type Words = ReturnType<typeof wordsFrom>;

/** A note as people write one; every line holds a word no other line has. */
function note({ below, word }: Words): string {
  const odd = [
    () => `# Asked in the review: ${word()}`,
    () => `remark:   "two   spaces, a: colon ${word()}"`,
    () => `folded: >-\n  one ${word()}\n  two ${word()}`,
    () => `display_ko: 검색 ${word()}  # 사람이 고친 이름`,
    () => `list:\n  - 'it''s ${word()}'\n  # between two entries ${word()}`,
  ];
  const lines = [
    () => `${'아주 긴 줄 '.repeat(3_000)} ${word()}`,
    () => `Two spaces at its end ${word()}  `,
    () => `\t- [ ] 할 일 ${word()} — “따옴표”`,
    () => `<!-- kept for later ${word()} -->`,
  ];
  const body = Array.from({ length: 3 }, () => lines[below(lines.length)]()).join('\n');
  const text = `---\nkind: element\ntitle: ${word()}\n${odd[below(odd.length)]()}\n---\n\n# 제목 ${word()}\n${body}${below(2) ? '\n' : ''}`;
  return below(3) ? text : text.replaceAll('\n', '\r\n');
}

const linesOf = (text: string) => text.split(/\r?\n/).filter((line) => line.trim() !== '');

interface Writer {
  name: string;
  /** The files there before, by path; the page reads `notes/a.md` first where it edits a note. */
  files(words: Words): Record<string, string>;
  /** The paths another program changes, each in a run of its own. */
  others: string[];
  /** A path whose lines the person asked to go. */
  drops?: string;
  /** Before the other program can come: what the person or the app read. */
  read?(disk: AppDisk): Promise<string>;
  write(disk: AppDisk, read: string): Promise<unknown>;
}

const A = 'notes/a.md';
const oneNote = (words: Words) => ({ [A]: note(words) });
const readA = async (disk: AppDisk) => disk.text(A)!;
const folderOf = (disk: AppDisk) => disk.folder.getDirectoryHandle('notes');
const STAMP = '2026-12-19T00-00-00';
const entry = { at: '2026-09-06T13:45:43Z', kind: 'lint' as const, summary: 'disagreement 1', writer: 'human' };
const connector = { id: 'c1', name: 'notion', transport: 'stdio' as const, command: '/bin/npx', args: [], env: [], headers: [], enabled: false };
const round = { id: 'r1', name: 'Pages', kind: 'ontology' as const, cadence: { every: 'hour' as const }, enabled: true, query: '', createdAt: '2026-09-17T00:00:00.000Z', nextDueAt: '2026-09-17T01:00:00.000Z' };
const ledgerLine = { v: 1 as const, id: 'l1', roundId: 'nightly', roundName: 'Check the map', kind: 'mapCheck' as const, trigger: 'clock' as const, startedAt: '2026-12-17T03:00:00.000Z', endedAt: '2026-12-17T03:00:02.000Z', outcome: 'notChecked' as const, end: 'stopped' as const, counts: null, branch: null, otherBranch: null, detail: null, wallMs: 1, cpuMs: 1, newest: [] };
const receipt = { v: 1 as const, id: 's:1', at: '2026-08-22T04:00:00.000Z', updatedAt: '2026-08-22T04:00:00.000Z', agent: 'claude-acp', request: '정리해줘', tool: 'add_relations', decision: 'allowed' as const, result: 'pending' as const, items: [] };

const WRITERS: Writer[] = [
  {
    name: 'the editor saves a note', files: oneNote, others: [A],
    write: async (disk) => {
      const file = await (await folderOf(disk)).getFileHandle('a.md');
      const seen = await file.getFile();
      await replaceFile(file, `${await seen.text()}\nOne line more.`, await versionOf(seen));
    },
  },
  {
    name: 'a file is opened, changed and written back', files: oneNote, others: [A],
    write: async (disk) => {
      const file = await openToChange(await folderOf(disk), 'a.md');
      await file.write(`${file.text}\nOne line more.`);
    },
  },
  { name: 'a note is made', files: oneNote, others: ['notes/new.md'], write: async (disk) => createFile(await folderOf(disk), 'new.md', '# Made') },
  { name: 'a note is deleted', files: oneNote, others: [A], drops: A, read: readA, write: async (disk, text) => removeFile(await folderOf(disk), 'a.md', { text }) },
  { name: 'a wiki page is made', files: () => ({}), others: ['wiki/new.md'], write: (disk) => createWikiFile(disk.folder, 'wiki/new.md', '# Made') },
  { name: 'a new wiki page is taken back', files: oneNote, others: [A], drops: A, read: readA, write: (disk, text) => deleteWikiFile(disk.folder, A, text) },
  {
    name: 'a round puts a page back beside a copy of its own', files: oneNote, others: [A, '.ontology-atlas/undone/a.md'], read: readA,
    write: async (disk, text) => {
      await keepCopy(disk.folder, '.ontology-atlas/undone/a.md', text);
      await replaceWikiFile(disk.folder, A, 'As it was.', text);
    },
  },
  { name: 'the wiki log gets a line', files: (words) => ({ 'wiki/_log.md': note(words) }), others: ['wiki/_log.md'], write: (disk) => appendWikiLog(disk.folder, entry) },
  { name: 'concepts are moved away', files: (words) => ({ [A]: note(words), 'notes/b.md': note(words) }), others: [A, 'notes/b.md'], write: (disk) => moveConceptDocuments(disk.folder, [A, 'notes/b.md'], STAMP) },
  {
    name: 'concepts are put back', files: (words) => ({ [`.ontology-atlas/removed/${STAMP}/${A}`]: note(words) }), others: [A],
    write: (disk) => restoreConceptDocuments(disk.folder, [A], STAMP),
  },
  {
    name: 'a block is exported', files: (words) => ({ 'notes/b.md': note(words) }), others: [A, 'notes/b.md', 'block-manifest.json'],
    write: (disk) => writeBlockToDirectory(disk.folder, [{ slug: 'notes/a', content: 'A' }, { slug: 'notes/c', content: 'C' }], '{"schemaVersion":"x"}'),
  },
  { name: 'a connector is added', files: () => ({}), others: ['.ontology-atlas/connectors.json'], write: (disk) => createVaultFileConnectorStore(disk.folder).upsert(connector) },
  { name: 'a schedule is saved', files: () => ({}), others: ['.ontology-atlas/rounds.json'], write: (disk) => createVaultFileRoundStore(disk.folder).upsert(round) },
  { name: 'a round is recorded', files: (words) => ({ '.ontology-atlas/rounds-ledger.jsonl': note(words) }), others: ['.ontology-atlas/rounds-ledger.jsonl'], write: (disk) => createVaultRoundLedger(disk.folder).append(ledgerLine) },
  { name: 'a receipt is written', files: () => ({}), others: ['.ontology-atlas/acp-work.jsonl'], write: (disk) => createVaultAgentWorkReceiptStore(disk.folder).append(receipt) },
  {
    name: 'a starter is written', files: oneNote, others: ['AGENTS.md', 'README.md', 'wiki/_template.md'],
    write: (disk) => writeVaultStarter(disk.folder, 'en', { map: true, wiki: true, organization: true }),
  },
];

/** Runs `writer` while `path` is changed right before command `at`; whether it came to that. */
async function whileAnother(writer: Writer, path: string, at: number, seed: number): Promise<boolean> {
  const words = wordsFrom(seed);
  const held = writer.files(words);
  const disk = openAppDisk(held);
  const read = (await writer.read?.(disk)) ?? '';
  const from = disk.calls.length;
  let left: string | null = null;
  disk.before(() => {
    if (left !== null || disk.calls.length < from + at) return;
    const now = disk.text(path);
    // It changes what it reads, and does not bring back a file that has gone.
    if (now === undefined && path in held) return;
    left = now === undefined ? note(words) : `${now}\nWritten by an agent meanwhile ${words.word()}.`;
    disk.write(path, left, seed % 2 === 0);
  });
  const answer = await writer.write(disk, read).then((value) => JSON.stringify(value) ?? 'done', String);
  const came = disk.calls.length > from + at;
  const kept = new Map(Object.entries(held));
  if (left !== null) kept.set(path, left);
  const asked = new Set(writer.drops ? linesOf(held[writer.drops]) : []);
  const after = new Set(disk.paths().flatMap((name) => linesOf(disk.text(name)!)));
  const lost = [...kept].flatMap(([name, text]) => linesOf(text).filter((line) => !after.has(line) && !asked.has(line)).map((line) => `${name}: ${line.slice(0, 80)}`));
  expect(lost, `${writer.name}, while another program writes ${path} before command ${at} (seed ${seed}); it answered ${answer.slice(0, 300)}`).toEqual([]);
  return came;
}

describe('another program writes the same files while the page does', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(WRITERS)('no line is lost while $name', async (writer) => {
    let seed = WRITERS.indexOf(writer) * 10_000;
    for (const path of writer.others) {
      for (let round = 0; round < 3; round += 1) {
        let at = 0;
        while (await whileAnother(writer, path, at, (seed += 1))) at += 1;
        expect(at, 'the writer sent commands').toBeGreaterThan(0);
      }
    }
  });
});
