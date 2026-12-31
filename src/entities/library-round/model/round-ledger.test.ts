import { afterEach, describe, expect, it, vi } from 'vitest';

import { openAppDisk } from '@/tests/helpers/app-disk';
import type { OperationFakes } from '@/tests/helpers/fake-operations';

import { type MapCheckRun, mapCheckLedgerLine } from './map-check-run';
import { ROUNDS_LEDGER_CAP, type RoundPassEntry, appendToLedgerText, createVaultRoundLedger } from './round-ledger';

const LEDGER = '.ontology-atlas/rounds-ledger.jsonl';

type Whole<Written> = { [Key in keyof Written]-?: Written[Key] };

/** Every field a pass can have, so one the page writes and Rust reads otherwise fails here. */
const FULL = {
  id: 'full',
  roundId: 'r1',
  roundName: 'Recheck',
  kind: 'recheck',
  startedAt: '2026-09-17T01:00:00.000Z',
  endedAt: '2026-09-17T01:00:04.000Z',
  outcome: 'rechecked',
  checked: 14,
  stale: ['wiki/refunds'],
  changedSources: [{ path: 'sources/terms.md', pages: ['wiki/refunds'] }],
  written: ['wiki/plan.md'],
  refused: ['.env'],
  called: ['mcp__confluence__search'],
  places: ['wiki'],
  agentTurns: 1,
  summary: 'One binding gap',
  trigger: 'saved',
  note: 'stopped',
  undone: [{ path: 'wiki/plan.md', reason: 'duplicate-key', key: 'status', action: 'restored', copy: '.ontology-atlas/undone/p1/wiki/plan.md' }],
  leftAsIs: ['wiki/notes.md'],
  recheck: {
    head: 'a'.repeat(40),
    commit: 'b'.repeat(40),
    concepts: [{
      slug: 'capabilities/keys', path: 'capabilities/keys.md', outcome: 'left', files: ['src/keys.ts'], reason: 'Moved', passage: 'ships once',
      leftReason: 'refused-path', leftPath: '.env.local', basis: 'c1 src/keys.ts@c2', source: '/work/keys', comparedFrom: 'c1',
      edits: [{ passage: 'ships once', replacement: 'ships twice', check: 'doubted', doubt: 'src/keys.ts ships once more on a retry' }],
    }],
    sentBytes: 2048,
    waiting: 3,
    skippedUncommitted: 1,
    ignored: 1,
    hold: { reason: 'refused', detail: 'git-timeout: commit' },
    error: 'commit-refused',
    detail: 'fatal: Unable to create index.lock',
    restored: 2,
    copy: '.ontology-atlas/undone/p1/',
    undoOf: 'p0',
    undone: ['capabilities/pay.md'],
    rewritten: ['capabilities/ship.md'], diskDiffers: ['capabilities/ship.md'],
  },
} satisfies Whole<RoundPassEntry>;

const gap = (id: string): RoundPassEntry => ({
  id, startedAt: '2026-09-17T01:12:00.000Z', endedAt: '2026-09-17T08:55:00.000Z', outcome: 'asleep', checked: 0,
  stale: [], written: [], refused: [], called: [], agentTurns: 0, summary: '', trigger: 'clock',
});

const run: MapCheckRun = {
  id: 'm1', roundId: 'nightly', roundName: 'Check the map', trigger: 'clock',
  startedAt: '2026-12-17T03:00:00.000Z', endedAt: '2026-12-17T03:00:02.000Z', end: 'checked',
  counts: { concepts: 87, compared: 84, notDated: 3, partlyListed: true, hasCode: true, totalFindings: 59, newFindings: 2, foundConcepts: 55, changedConcepts: 51, newConcepts: 2, tooMany: false, isFirst: false, newKnown: true },
  branch: 'main', otherBranch: null, detail: null, wallMs: 2_000, cpuMs: 6_600,
};
const ENDS = ['nothingCompared', 'noGit', 'stopped', 'overTime', 'failedFolder', 'failedGit', 'failedRecord'] as const satisfies readonly MapCheckRun['end'][];

afterEach(() => vi.unstubAllGlobals());

describe('the rounds ledger of a folder', () => {
  it('reads back every field of the lines it wrote, oldest first, with map checks apart', async () => {
    const disk = openAppDisk();
    const ledger = createVaultRoundLedger(disk.folder);
    expect(await ledger.read()).toEqual({ passes: [], mapChecks: [], newer: 0, damaged: 0 });
    const full = structuredClone<RoundPassEntry>(FULL);
    const checks = [run, ...ENDS.map((end): MapCheckRun => ({ ...run, id: end, end, counts: null, detail: 'fatal: bad object' }))];
    await ledger.append(full);
    for (const check of checks) await ledger.append(mapCheckLedgerLine(check, [['capabilities/pay', 'codeChanged', 'src/pay.ts']]));
    await ledger.append(gap('asleep'));
    const { passes, mapChecks, newer } = await ledger.read();
    expect(passes).toEqual([full, expect.objectContaining(gap('asleep'))]);
    expect(passes[1]).toMatchObject({ roundId: null, recheck: null });
    expect(mapChecks).toEqual(checks);
    expect(newer).toBe(0);
  });

  it('counts the lines a newer Atlas wrote and those damaged, and keeps them when it adds its own', async () => {
    const newer = '{"v":2,"run":"2027"}';
    const disk = openAppDisk({ [LEDGER]: `${newer}\n{ broken\n` });
    const ledger = createVaultRoundLedger(disk.folder);
    await ledger.append(gap('own'));
    expect(await ledger.read()).toMatchObject({ passes: [{ id: 'own' }], newer: 1, damaged: 1 });
    expect(disk.text(LEDGER)!.split('\n').slice(0, 2)).toEqual([newer, '{ broken']);
  });

  it.each(['vault-record-unreadable', 'deadline-passed', 'vault-root-not-granted', 'vault-missing'] as const)('says why a ledger was not read, never that nothing ran: %s', async (code) => {
    const unreadable: OperationFakes = { vault_rounds_ledger: () => ({ refused: { code, class: 'outside', retry: { kind: 'ask' } } }) };
    const disk = openAppDisk({}, unreadable);
    await expect(createVaultRoundLedger(disk.folder).read()).rejects.toMatchObject({ code });
  });
});

describe('a line added to the ledger', () => {
  it('starts with its format, and marks a map check so that an older build reads past it', () => {
    const [pass, checked, failed] = [gap('p1'), mapCheckLedgerLine(run, []), mapCheckLedgerLine({ ...run, end: 'noGit' }, [])]
      .map((line) => JSON.parse(appendToLedgerText('', line)) as Record<string, unknown>);
    expect(Object.keys(pass!).slice(0, 2)).toEqual(['v', 'id']);
    expect(checked).toMatchObject({ v: 1, kind: 'mapCheck', outcome: 'checked' });
    expect(failed).toMatchObject({ kind: 'mapCheck', outcome: 'notChecked', end: 'noGit' });
  });

  it('keeps the newest entries when the cap is reached', () => {
    let text = '';
    for (let i = 0; i < ROUNDS_LEDGER_CAP + 5; i += 1) text = appendToLedgerText(text, gap(`p${i}`));
    const ids = text.trim().split('\n').map((line) => (JSON.parse(line) as { id: string }).id);
    expect(ids).toHaveLength(ROUNDS_LEDGER_CAP);
    expect([ids[0], ids.at(-1)]).toEqual(['p5', `p${ROUNDS_LEDGER_CAP + 4}`]);
  });
});
