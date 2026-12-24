import { afterEach, describe, expect, it, vi } from 'vitest';

import { libraryRingRun, seatRuns } from './use-work-run';
import { workRuns } from './work-run-store';
import { turnScreen, type TurnRun } from './turn-run';

const FOLDER = 'local:launch';
const ROOT = '/Users/probe/launch';
const OWNER = `${ROOT}:claude-acp`;
const begin = () => workRuns.beginTurn({
  folder: FOLDER, folderName: 'launch', owner: OWNER, runtimeId: 'claude-acp', agent: 'Claude Agent', door: 'compile', request: '', startedAt: 1_000, stop: null,
});
const turn = (id: number) => {
  const entry = workRuns.read().runs.get(`turn:${id}`);
  return entry?.kind === 'turn' ? entry.run : (null as unknown as TurnRun);
};
const write = (path: string, status = 'completed') => ({ id: path, toolKind: 'edit', status, title: `Write ${path}`, rawInput: { file_path: `${ROOT}/${path}` } });
const asking = (target: string) => ({ kind: 'writing', label: null, target, asking: true, request: { action: 'edit' as const, target } });

afterEach(() => workRuns.reset());

describe('a Library turn that may write, held by the app session', () => {
  it('counts each file once as it is written, and ends naming what it wrote', () => {
    const id = begin();
    workRuns.observeTurnTool(id, write('wiki/a.md'), ROOT);
    workRuns.observeTurnTool(id, write('wiki/a.md'), ROOT);
    workRuns.observeTurnTool(id, write('wiki/b.md', 'in_progress'), ROOT);
    expect(turn(id).written).toEqual(['wiki/a.md']);
    workRuns.finishTurn(id, { outcome: 'completed', events: [write('wiki/a.md'), write('wiki/b.md')], vaultRoot: ROOT }, 2_000);
    expect(turn(id)).toMatchObject({ phase: 'written', written: ['wiki/a.md', 'wiki/b.md'], card: 'open', unseen: true });
  });

  it("keeps each conversation's latest turn once it has nothing left to say, for its door", () => {
    const end = (id: number) => {
      workRuns.finishTurn(id, { outcome: 'completed', events: [], vaultRoot: ROOT }, 2_000);
      workRuns.closeRun(`turn:${id}`);
    };
    const [first, second] = [begin(), begin()];
    [first, second].forEach(end);
    workRuns.beginScheduled({ id: 'pass-1', roundId: 'r', name: 'Pages', lane: 'wiki-check' as never, folder: FOLDER, startedAt: 3_000 });
    expect([...workRuns.read().runs.keys()]).toEqual([`turn:${second}`, 'scheduled:pass-1']);
  });

  it('leaves an Unknowns turn off the Library ring, which still follows a Library turn', () => {
    for (const door of ['settle', 'answer'] as const) {
      workRuns.beginTurn({
        folder: FOLDER, folderName: 'launch', owner: `unknowns:${OWNER}`, runtimeId: 'claude-acp', agent: 'Claude Agent', door, request: '', startedAt: 500, stop: null,
      });
    }
    expect(libraryRingRun(workRuns.read(), FOLDER)).toBeNull();
    const compile = begin();
    expect(libraryRingRun(workRuns.read(), FOLDER)?.run.id).toBe(compile);
  });

  it('marks a run tool or a write outside the folder as beyond what Atlas can see', () => {
    const id = begin();
    workRuns.finishTurn(id, {
      outcome: 'completed',
      events: [{ id: 'x', toolKind: 'execute', status: 'completed', title: 'npm test' }, { ...write('wiki/a.md'), rawInput: { file_path: '/etc/hosts' } }],
      vaultRoot: ROOT,
    }, 2_000);
    expect(turn(id)).toMatchObject({ phase: 'answered', beyond: true, written: [] });
  });

  it('steps an asking card aside only while Running shows that same request, and brings it back after', () => {
    const id = begin();
    const seated = () => seatRuns(workRuns.read()).map((entry) => entry.key);
    const askingFor = (waitKey: string | null) => ({ ...asking('wiki/a.md'), request: { action: 'edit' as const, target: 'wiki/a.md', waitKey } });
    workRuns.showWaits(new Set(['session-1:7']));
    workRuns.observeTurnWork(id, askingFor('session-1:7'), 5_000);
    expect(seated()).toEqual([]);
    workRuns.showWaits(new Set());
    expect(seated()).toEqual([`turn:${id}`]);
  });

  it('keeps an asking card whose request Running does not show, or whose key is not known', () => {
    const id = begin();
    const seated = () => seatRuns(workRuns.read()).map((entry) => entry.key);
    workRuns.showWaits(new Set(['session-2:3']));
    workRuns.observeTurnWork(id, { ...asking('wiki/a.md'), request: { action: 'edit' as const, target: 'wiki/a.md', waitKey: 'session-1:7' } }, 5_000);
    expect(seated()).toEqual([`turn:${id}`]);
    workRuns.observeTurnWork(id, asking('wiki/a.md'), 6_000);
    expect(seated()).toEqual([`turn:${id}`]);
  });

  it('brings a hidden card back when a request waits, keeping when the wait began', () => {
    const id = begin();
    workRuns.hideActive();
    expect(turn(id).card).toBe('hidden');
    workRuns.observeTurnWork(id, asking('wiki/a.md'), 5_000);
    workRuns.observeTurnWork(id, asking('wiki/a.md'), 9_000);
    expect(turn(id)).toMatchObject({ phase: 'asking', card: 'open', ask: { action: 'edit', target: 'wiki/a.md', since: 5_000 } });
  });

  it('shows stopping until the turn has ended, then stopped with the cut-off write named', () => {
    const id = begin();
    const stop = vi.fn();
    workRuns.setTurnStop(id, stop);
    workRuns.observeTurnWork(id, asking('wiki/a.md'), 5_000);
    workRuns.stopRun(`turn:${id}`);
    workRuns.stopRun(`turn:${id}`);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(turn(id)).toMatchObject({ phase: 'stopping', ask: null, endedAt: null });
    workRuns.observeTurnWork(id, { kind: 'writing', label: null, target: null, asking: true }, 6_000);
    expect(turn(id).phase).toBe('stopping');
    workRuns.finishTurn(id, { outcome: 'cancelled', events: [write('wiki/a.md'), write('wiki/b.md', 'in_progress')], vaultRoot: ROOT }, 7_000);
    expect(turn(id)).toMatchObject({ phase: 'stopped', written: ['wiki/a.md'], partial: ['wiki/b.md'], card: 'open' });
  });

  it('ends a turn of another folder when the folder is switched, through its own stop', () => {
    const id = begin();
    const stop = vi.fn();
    workRuns.setTurnStop(id, stop);
    workRuns.leaveFolder('local:other', 3_000);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(turn(id)).toMatchObject({ phase: 'stopping', switched: true });
    workRuns.finishTurn(id, { outcome: 'cancelled', events: [], vaultRoot: ROOT }, 4_000);
    expect(turn(id)).toMatchObject({ phase: 'switched', card: 'open' });
  });

  it('draws no card while its conversation is on screen, and reports only to its owner', () => {
    const id = begin();
    expect(workRuns.turnOwnedBy(OWNER)).toBe(id);
    expect(workRuns.turnOwnedBy(`${ROOT}:codex-acp`)).toBeNull();
    workRuns.enterTurnStage(OWNER);
    workRuns.finishTurn(id, { outcome: 'completed', events: [write('wiki/a.md')], vaultRoot: ROOT }, 2_000);
    expect(turn(id)).toMatchObject({ phase: 'written', card: 'closed', unseen: false });
    expect(workRuns.activeTurn(FOLDER)).toBeNull();
  });

  it('leaves an answer to the card when its conversation stands on a screen a navigation is leaving', () => {
    const id = begin();
    workRuns.enterTurnStage(OWNER, () => false);
    workRuns.finishTurn(id, { outcome: 'completed', events: [], vaultRoot: ROOT }, 2_000);
    workRuns.leaveTurnStage(OWNER);
    expect(turn(id)).toMatchObject({ phase: 'answered', card: 'open', unseen: true });
    expect(seatRuns(workRuns.read()).map((entry) => entry.key)).toEqual([`turn:${id}`]);
  });
});

describe('a turn that ends early with work still open', () => {
  const stoppedWith = (events: Parameters<typeof workRuns.finishTurn>[1]['events']) => {
    const id = begin();
    workRuns.observeTurnWork(id, asking('wiki/a.md'), 5_000);
    workRuns.stopRun(`turn:${id}`);
    workRuns.finishTurn(id, { outcome: 'cancelled', events, vaultRoot: ROOT }, 7_000);
    return turn(id);
  };
  const concept = (tool: string, rawInput: unknown) => ({ id: tool, toolKind: 'other', status: 'pending', title: `mcp__atlas-vault__${tool}`, rawInput });
  const command = (status: string) => ({ id: 'x', toolKind: 'execute', status, title: 'npm test' });

  it.each(['pending', 'in_progress', 'failed', 'cancelled'])('names a write it left %s, and keeps the card', (status) => {
    expect(stoppedWith([write('wiki/a.md', status)])).toMatchObject({ partial: ['wiki/a.md'], card: 'open' });
  });

  it.each([
    ['patch_concept', { slug: 'capabilities/a' }],
    ['add_concepts', { concepts: [{ slug: 'capabilities/a' }] }],
    ['add_relations', { relations: [{ from: 'capabilities/a', to: 'capabilities/b' }] }],
    ['rename_concept', { oldSlug: 'capabilities/a', newSlug: 'capabilities/b', confirm: true }],
    ['merge_concepts', { fromSlug: 'capabilities/a', intoSlug: 'capabilities/b', confirm: true }],
  ])('names the concept of an unfinished %s', (tool, input) => {
    expect(stoppedWith([concept(tool, input)])).toMatchObject({ partial: ['capabilities/a'], card: 'open' });
  });

  it.each(['pending', 'in_progress', 'failed', 'cancelled'])('never passes over a command left %s', (status) => {
    expect(stoppedWith([command(status)])).toMatchObject({ beyond: true, card: 'open' });
  });

  it('never passes over an unfinished write it cannot name, or one outside the folder', () => {
    expect(stoppedWith([concept('patch_concept', {})])).toMatchObject({ beyond: true, partial: [] });
    expect(stoppedWith([{ ...write('wiki/a.md', 'failed'), rawInput: { file_path: '/etc/hosts' } }])).toMatchObject({ beyond: true, partial: [] });
  });

  it('names a write still in flight before one that had already failed', () => {
    expect(stoppedWith([write('wiki/a.md', 'failed'), write('wiki/b.md', 'pending')]).partial).toEqual(['wiki/b.md', 'wiki/a.md']);
  });

  it('drops a write that a later completed call of the same name finished, and keeps one that came after it', () => {
    const retried = concept('patch_concept', { slug: 'capabilities/a' });
    const landed = { ...concept('add_concepts', { concepts: [{ slug: 'capabilities/b' }, { slug: 'capabilities/a' }] }), status: 'completed' };
    expect(stoppedWith([write('wiki/a.md', 'failed'), write('wiki/a.md'), retried, landed]).partial).toEqual([]);
    expect(stoppedWith([write('wiki/a.md'), write('wiki/a.md', 'failed')]).partial).toEqual(['wiki/a.md']);
  });

  it('does not say a completed turn wrote nothing when a command of it failed', () => {
    const id = begin();
    workRuns.finishTurn(id, { outcome: 'completed', events: [command('failed')], vaultRoot: ROOT }, 2_000);
    expect(turn(id)).toMatchObject({ phase: 'answered', beyond: true });
  });

  it('closes without a card when only a read was open', () => {
    expect(stoppedWith([{ ...write('wiki/a.md', 'pending'), toolKind: 'read' }])).toMatchObject({ partial: [], beyond: false, card: 'closed' });
  });
});

describe('the screen a turn belongs to', () => {
  it('sends a typed question back to the screen it was asked on', () => {
    expect(turnScreen({ door: 'typed-organization' })).toBe('organization');
    expect(turnScreen({ door: 'typed-measures' })).toBe('measures');
    expect(turnScreen({ door: 'typed-flow' })).toBe('flow');
    expect(turnScreen({ door: 'typed-deliverables' })).toBe('deliverables');
    expect(turnScreen({ door: 'typed-unverified' })).toBe('unverified');
    expect(turnScreen({ door: 'typed' })).toBe('library');
  });

  it("sends a deliverable's write and fix to Deliverables, the read to Organization, the find to Measures, and the rest to the Library", () => {
    expect(turnScreen({ door: 'write-deliverable' })).toBe('deliverables');
    expect(turnScreen({ door: 'fix-deliverable' })).toBe('deliverables');
    expect(turnScreen({ door: 'read-sources' })).toBe('organization');
    expect(turnScreen({ door: 'find-measures' })).toBe('measures');
    expect(turnScreen({ door: 'find-flow' })).toBe('flow');
    expect(turnScreen({ door: 'settle' })).toBe('unverified');
    expect(turnScreen({ door: 'compile' })).toBe('library');
  });

  it("holds the folder for a deliverable's turn as for any other, so a second screen sees it active", () => {
    const id = workRuns.beginTurn({ folder: 'deliverables-folder', folderName: 'acme', owner: 'deliverables:/acme:claude', runtimeId: 'claude', agent: 'Claude', door: 'write-deliverable', request: '', startedAt: 1, stop: null });
    expect(workRuns.activeTurn('deliverables-folder')?.id).toBe(id);
    expect(workRuns.turnOwnedBy('deliverables:/acme:claude')).toBe(id);
    workRuns.finishTurn(id, { outcome: 'completed', events: [], vaultRoot: '/acme' }, 2);
    expect(workRuns.activeTurn('deliverables-folder')).toBeNull();
  });
});
