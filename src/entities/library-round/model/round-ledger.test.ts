import { describe, expect, it } from 'vitest';

import { type MapCheckRun, mapCheckLedgerLine, parseMapCheckRun } from './map-check-run';
import {
  ROUNDS_LEDGER_CAP,
  type RoundPassEntry,
  appendToLedgerText,
  createMemoryRoundLedger,
  parseRoundLedger,
  parseRoundPassEntry,
} from './round-ledger';

function pass(overrides: Partial<RoundPassEntry> = {}): RoundPassEntry {
  return {
    v: 1,
    id: 'p1',
    roundId: 'r1',
    roundName: 'Pages still match',
    kind: 'consistency',
    startedAt: '2026-09-17T01:00:00.000Z',
    endedAt: '2026-09-17T01:00:04.000Z',
    outcome: 'held',
    checked: 14,
    stale: [],
    written: [],
    refused: [],
    called: [],
    agentTurns: 0,
    summary: '14 pages checked · all held',
    trigger: 'clock',
    ...overrides,
  };
}

describe('round ledger', () => {
  it('appends one line per pass and reads them back oldest first', async () => {
    const ledger = createMemoryRoundLedger();
    await ledger.append(pass({ id: 'p1' }));
    await ledger.append(pass({ id: 'p2', outcome: 'stale', stale: ['payments-api'] }));
    const { passes: entries } = await ledger.read();
    expect(entries.map((entry) => entry.id)).toEqual(['p1', 'p2']);
    expect(entries[1].stale).toEqual(['payments-api']);
    expect(ledger.text()?.endsWith('\n')).toBe(true);
  });

  it('reads a map check apart from the passes, and an older build reads past it', async () => {
    const run: MapCheckRun = {
      v: 1, id: 'm1', roundId: 'nightly', roundName: 'Check the map', kind: 'mapCheck', trigger: 'clock',
      startedAt: '2026-12-17T03:00:00.000Z', endedAt: '2026-12-17T03:00:02.000Z', outcome: 'checked', end: 'checked',
      counts: { concepts: 87, compared: 84, notDated: 3, partlyListed: true, hasCode: true, totalFindings: 59, newFindings: 2, foundConcepts: 55, newConcepts: 2, tooMany: false, isFirst: false, newKnown: true },
      branch: 'main', otherBranch: null, detail: null, wallMs: 2_000, cpuMs: 6_600,
    };
    const failed: MapCheckRun = { ...run, id: 'm2', outcome: 'notChecked', end: 'failedGit', counts: null, detail: 'fatal: bad object' };
    const ledger = createMemoryRoundLedger();
    await ledger.append(mapCheckLedgerLine(run, [['capabilities/pay', 'codeChanged', 'src/pay.ts']]));
    await ledger.append(pass({ id: 'p1' }));
    await ledger.append(mapCheckLedgerLine(failed, []));
    expect(await ledger.read()).toEqual({ passes: [pass({ id: 'p1' })], mapChecks: [run, failed] });
    expect(parseRoundLedger(ledger.text()).map((entry) => entry.id)).toEqual(['p1']);
    expect(parseMapCheckRun(JSON.stringify({ ...run, counts: 'all' }))).toBeNull();
    expect(parseMapCheckRun(JSON.stringify({ ...run, end: 'perfect' }))).toBeNull();
  });

  it('keeps the newest entries when the cap is reached', () => {
    let text = '';
    for (let i = 0; i < ROUNDS_LEDGER_CAP + 5; i += 1) {
      text = appendToLedgerText(text, pass({ id: `p${i}` }));
    }
    const entries = parseRoundLedger(text);
    expect(entries).toHaveLength(ROUNDS_LEDGER_CAP);
    expect(entries[0].id).toBe('p5');
    expect(entries.at(-1)?.id).toBe(`p${ROUNDS_LEDGER_CAP + 4}`);
  });

  it('skips a line it cannot read and keeps the rest', () => {
    const text = [JSON.stringify(pass({ id: 'a' })), '{ broken', JSON.stringify(pass({ id: 'b' }))].join('\n');
    expect(parseRoundLedger(text).map((entry) => entry.id)).toEqual(['a', 'b']);
  });

  it('keeps which source changed under which pages, reads a run recorded without it, and knows the first run after saving', () => {
    const changedSources = [{ path: 'sources/terms.md', pages: ['wiki/refunds'] }];
    const text = [
      JSON.stringify(pass({ id: 'old', stale: ['wiki/refunds'] })),
      JSON.stringify({ ...pass({ id: 'new', stale: ['wiki/refunds'], trigger: 'saved' }), changedSources: [...changedSources, { pages: [] }] }),
    ].join('\n');
    const [old, recent] = parseRoundLedger(text);
    expect(old).not.toHaveProperty('changedSources');
    expect(recent).toMatchObject({ changedSources, trigger: 'saved' });
  });

  it('an asleep gap belongs to no round', () => {
    const entry = parseRoundPassEntry(
      JSON.stringify({
        v: 1,
        id: 'gap',
        startedAt: '2026-09-17T01:12:00.000Z',
        endedAt: '2026-09-17T08:55:00.000Z',
        outcome: 'asleep',
        checked: 0,
        stale: [],
        written: [],
        refused: [],
        agentTurns: 0,
        summary: 'asleep',
      }),
    );
    expect(entry?.outcome).toBe('asleep');
    expect(entry?.roundId).toBeUndefined();
    expect(entry?.trigger).toBe('clock');
  });

  it('keeps the reason a pass did less than asked, and drops a reason it does not know', () => {
    expect(parseRoundPassEntry(JSON.stringify(pass({ note: 'no-agent' })))?.note).toBe('no-agent');
    expect(parseRoundPassEntry(JSON.stringify({ ...pass(), note: 'sunspots' }))?.note).toBeUndefined();
  });

  it('round-trips an ontology review outcome and kind', () => {
    const entry = parseRoundPassEntry(JSON.stringify(pass({ kind: 'ontology', outcome: 'reviewed', summary: 'Review only' })));
    expect(entry?.kind).toBe('ontology');
    expect(entry?.outcome).toBe('reviewed');
  });

  it("reads the old builds' English filler on an ontology pass as no summary, and keeps the agent's own words", () => {
    // Filler older builds wrote for a pass with no agent.
    const filler = 'Read-only refinement review completed.';
    const legacy = parseRoundPassEntry(JSON.stringify(pass({ kind: 'ontology', outcome: 'failed', note: 'no-agent', summary: filler })));
    expect(legacy?.summary).toBe('');
    expect(legacy?.note).toBe('no-agent');
    expect(parseRoundPassEntry(JSON.stringify(pass({ kind: 'ontology', outcome: 'reviewed', summary: 'One binding gap' })))?.summary).toBe('One binding gap');
    // Only the ontology lane ever wrote that filler; another kind's summary is left as written.
    expect(parseRoundPassEntry(JSON.stringify(pass({ kind: 'service', summary: filler })))?.summary).toBe(filler);
  });

  it('keeps each page a pass left out of scope with the reason and what Atlas did, and drops an item it cannot read', () => {
    const undone = [
      { path: 'wiki/plan.md', reason: 'duplicate-key', key: 'status', action: 'restored', copy: '.ontology-atlas/undone/p1/wiki/plan.md' },
      { path: 'wiki/new.md', reason: 'not-draft', action: 'removed' },
      { path: 'wiki/theirs.md', reason: 'not-draft', action: 'left' },
    ];
    const line = JSON.stringify({ ...pass({ outcome: 'failed' }), leftAsIs: ['wiki/notes.md', 3], undone: [...undone, { path: 'wiki/x.md', reason: 'sunspots', action: 'restored' }, 'wiki/y.md'] });
    expect(parseRoundPassEntry(line)).toMatchObject({ undone, leftAsIs: ['wiki/notes.md'] });
    expect(parseRoundPassEntry(JSON.stringify(pass()))).not.toHaveProperty('undone');
    expect(parseRoundPassEntry(JSON.stringify(pass()))).not.toHaveProperty('leftAsIs');
  });

  it('keeps a recheck run with each concept it settled, and drops a concept or reason it cannot read', () => {
    const recheck = {
      diskDiffers: ['capabilities/ship.md'],
      head: 'a'.repeat(40),
      commit: 'b'.repeat(40),
      concepts: [
        { slug: 'capabilities/pay', path: 'capabilities/pay.md', outcome: 'accurate', files: ['src/pay.ts'], basis: 'c1 src/pay.ts@c2' },
        { slug: 'capabilities/ship', path: 'capabilities/ship.md', outcome: 'outdated', files: ['src/ship.ts'], reason: 'Ships twice now', passage: 'ships once' },
        { slug: 'capabilities/keys', path: 'capabilities/keys.md', outcome: 'left', files: [], leftReason: 'refused-path', leftPath: '.env.local' },
      ],
      sentBytes: 2048,
      waiting: 3,
      skippedUncommitted: 1,
      ignored: 1,
    };
    const line = JSON.stringify({
      ...pass({ kind: 'recheck', outcome: 'rechecked' }),
      recheck: { ...recheck, concepts: [...recheck.concepts, { slug: 'x', path: 'x.md', outcome: 'perfect' }], hold: { reason: 'weather' }, error: 'sunspots' },
    });
    const entry = parseRoundPassEntry(line);
    expect(entry).toMatchObject({ kind: 'recheck', outcome: 'rechecked', recheck });
    expect(entry?.recheck).not.toHaveProperty('hold');
    expect(entry?.recheck).not.toHaveProperty('error');
    const undo = parseRoundPassEntry(JSON.stringify({ ...pass({ kind: 'recheck', outcome: 'rechecked' }), recheck: { undoOf: 'p0', undone: ['capabilities/pay.md'], concepts: [] } }));
    expect(undo?.recheck).toMatchObject({ undoOf: 'p0', undone: ['capabilities/pay.md'], sentBytes: 0 });
  });

  it('rejects an entry with an outcome it does not know', () => {
    expect(parseRoundPassEntry(JSON.stringify(pass({ outcome: 'exploded' as RoundPassEntry['outcome'] })))).toBeNull();
  });
});
