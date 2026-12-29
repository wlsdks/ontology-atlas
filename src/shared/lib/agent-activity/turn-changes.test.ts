import { describe, expect, it } from 'vitest';
import type { ActivityEntry } from '@/shared/contract/vault';
import { deriveAgentWorkSessions } from './agent-work-session';
import { conceptsByTouches, turnChangeGroups } from './turn-changes';

const START = Date.parse('2026-12-11T08:16:12.000Z');

function log(lines: readonly (readonly [tool: string, target: string, summary: string, agent?: string, why?: string])[]): ActivityEntry[] {
  return lines.map(([tool, target, summary, agent = 'claude-code', why], index) => ({
    at: new Date(START + index * 1_000).toISOString(), tool, target, summary, agent, why: why ?? null,
  }));
}

const reworded = (from: string, to: string) => ['replace_relation', from, `replace ${from} --depends_on--> ${to} with --depends_on--> ${to}`, 'claude-code', 'The reason'] as const;
const removed = (from: string, to: string) => ['remove_relation', from, `remove ${from} --depends_on--> ${to}`, 'scripts'] as const;

const CLEAN_UP = log([
  ...Array.from({ length: 9 }, (_, index) => reworded(`capabilities/a${index % 4}`, `elements/r${index}`)),
  ['patch_concept', 'shop', 'patch_concept shop'],
  ...Array.from({ length: 10 }, (_, index) => removed(`capabilities/a${index % 4}`, `elements/x${index}`)),
  ['patch_concept', 'shop', 'patch_concept shop'],
]);

describe('what one turn changed', () => {
  it('counts ten removed and nine rewritten relations as relations, and one concept edited twice as one concept', () => {
    const [session] = deriveAgentWorkSessions(CLEAN_UP, START);
    expect(session!.entries).toHaveLength(21);
    expect(session!.counts).toEqual({
      concepts: { added: 0, edited: 1, removed: 0 },
      relations: { added: 0, edited: 9, removed: 10 },
    });
  });

  it('lists the relations it removed, then those whose reason it rewrote, then the concept', () => {
    const groups = turnChangeGroups(CLEAN_UP);
    expect(groups.map(({ kind, count }) => [kind, count])).toEqual([['relationsRemoved', 10], ['relationsReworded', 9], ['conceptsEdited', 1]]);
    expect(groups[0]!.lines[0]).toEqual({ slug: 'capabilities/a0', toSlug: 'elements/x0', why: null });
    expect(groups[1]!.lines[0]).toEqual({ slug: 'capabilities/a0', toSlug: 'elements/r0', why: 'The reason' });
    expect(groups[2]!.lines).toEqual([{ slug: 'shop', toSlug: null, why: null }]);
  });

  it('tells a relation pointed at another concept, or given another type, apart from one with a new reason', () => {
    const groups = turnChangeGroups(log([
      ['replace_relation', 'a', 'replace a --depends_on--> b with --depends_on--> c'],
      ['replace_relation', 'a', 'replace a --depends_on--> d with --relates_to--> d'],
      reworded('a', 'e'),
    ]));
    expect(groups.map(({ kind, lines }) => [kind, lines.map(({ toSlug }) => toSlug)])).toEqual([['relationsReworded', ['e']], ['relationsChanged', ['c', 'd']]]);
  });

  it('counts the rows of a batch that names none, and lists only what the log names', () => {
    const [added, edited] = turnChangeGroups(log([
      ['add_concepts', '(batch)', 'add_concepts 46 rows written'],
      ['add_concepts', 'capabilities/one', 'add_concepts 1 rows written'],
      ['patch_concept', 'capabilities/one', 'patch_concept capabilities/one'],
      ['rename_concept', 'capabilities/new', 'rename capabilities/old → capabilities/new'],
    ]));
    expect(added).toMatchObject({ kind: 'conceptsAdded', count: 47, lines: [{ slug: 'capabilities/one' }] });
    expect(edited).toMatchObject({ kind: 'conceptsRenamed', count: 1, lines: [{ slug: 'capabilities/old', toSlug: 'capabilities/new' }] });
  });

  it('keeps a relation whose words it cannot read in the count, on the concept the line names', () => {
    expect(turnChangeGroups(log([['remove_relation', 'capabilities/a', 'something else']]))).toEqual([
      { kind: 'relationsRemoved', count: 1, lines: [{ slug: 'capabilities/a', toSlug: null, why: null }] },
    ]);
  });

  it('orders the concepts by how many of the lines are theirs, the one the turn touched last first among equals', () => {
    const touches = conceptsByTouches(turnChangeGroups(CLEAN_UP));
    expect(touches.map(({ count }) => count)).toEqual([6, 5, 4, 4, 1]);
    expect(conceptsByTouches(turnChangeGroups(log([
      ['patch_concept', 'a', 'patch_concept a'], ['patch_concept', 'b', 'patch_concept b'],
    ]))).map(({ slug }) => slug)).toEqual(['b', 'a']);
  });
});
