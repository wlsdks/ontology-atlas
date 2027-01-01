import { describe, expect, it } from 'vitest';

import type { ConflictPair, HarnessConflictsRead } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';
import type { SetupFault } from '@/widgets/harness-setup';

import { BIG_OUTPUT_PROPOSAL, improveStateFixture } from '../ui/improve/improve-state.fixture';
import { chooseStartHero, rowOfHero } from './start-hero';

const side = (branch: string) => ({ branch, path: null, head: 'a', committedAtMs: 0, agent: null, inProgress: false, uncommittedFiles: 0 });
const pair = (id: string, quiet: string[] = []): ConflictPair => ({ id, a: side('one'), b: side('two'), bIsBase: false, quiet, files: [] });
const read = (pairs: ConflictPair[]): HarnessConflictsRead => ({ state: 'read', readAtMs: 0, base: 'main', branches: 2, compared: [], pairs, clean: [], untried: [] });
const cap: SetupFault = { kind: 'codex-cap', tab: 'context', path: 'AGENTS.md', itemKey: 'file:AGENTS.md', files: ['AGENTS.md'], problem: { kind: 'codex-cap', key: 'cap', itemKey: 'file:AGENTS.md', bytes: 40_000, tools: ['codex'] } };
const status = (kind: 'never' | 'checking' | 'off' | 'unsupported' | 'checked', checkedAtMs: number | null) => improveStateFixture({ status: { kind, done: 0, total: 0, checkedAtMs }, proposals: [BIG_OUTPUT_PROPOSAL] });
const connected = { isConnected: true, lacksConnection: false, faults: [], conflicts: null, improve: null };

describe('chooseStartHero', () => {
  it('asks for the code folder before anything a map alone could say', () => {
    expect(chooseStartHero({ ...connected, isConnected: false, lacksConnection: true, faults: [cap] })?.kind).toBe('connect');
  });

  it('draws what is broken before a conflict, and a conflict before what was measured', () => {
    const both = { ...connected, conflicts: read([pair('p')]), improve: status('checked', 1) };
    expect(chooseStartHero({ ...both, faults: [cap] })?.kind).toBe('fault');
    expect(chooseStartHero(both)?.kind).toBe('conflict');
    expect(chooseStartHero({ ...both, conflicts: read([]) })?.kind).toBe('pattern');
  });

  it('draws a conflict nobody settled before one that stands still', () => {
    expect(chooseStartHero({ ...connected, conflicts: read([pair('quiet', ['one']), pair('open')]) })).toMatchObject({ pair: { id: 'open' } });
  });

  it('offers the measuring only where it can still be done', () => {
    expect(chooseStartHero({ ...connected, improve: status('never', null) })).toEqual({ kind: 'unmeasured', running: false });
    expect(chooseStartHero({ ...connected, improve: status('checking', null) })).toEqual({ kind: 'unmeasured', running: true });
    expect(chooseStartHero({ ...connected, improve: status('off', null) })).toBeNull();
    expect(chooseStartHero({ ...connected, improve: status('unsupported', null) })).toBeNull();
  });

  it('draws nothing large on a calm day', () => {
    expect(chooseStartHero(connected)).toBeNull();
    expect(rowOfHero(null)).toBeNull();
  });
});
