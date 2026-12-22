import { describe, expect, it } from 'vitest';

import { CLAUDE_HISTORY, CODEX_HISTORY } from '../../../../tests/fixtures/acp-session-load';
import { turnToolFact, type TurnToolEvent } from './turn-run';

const ROOT = '/vault';
type Update = (typeof CLAUDE_HISTORY)[number];

/** The read of Atlas's own server as each adapter reports it, with the same call made to another tool. */
const claudeRead = CLAUDE_HISTORY.find((update) => update.name === 'mcp__atlas-vault__get_concepts')!;
const codexRead = CODEX_HISTORY.find((update) => update.title === 'mcp.atlas-vault.get_concepts')!;

/** A conversation row keeps Claude's structured name as its title (`rowTitle`). */
const eventOf = (update: Update, title: string, rawInput: unknown): TurnToolEvent =>
  ({ id: String(update.toolCallId), toolKind: String(update.kind), status: 'completed', title, rawInput });
const claude = (tool: string, input: unknown, server = 'atlas-vault') => eventOf(claudeRead, `mcp__${server}__${tool}`, input);
const codex = (tool: string, input: unknown, server = 'atlas-vault') => eventOf(codexRead, `mcp.${server}.${tool}`, { server, tool, arguments: input });

describe("what an agent's completed tool call changed", () => {
  it('names one concept write the same from Claude and from Codex', () => {
    expect([claudeRead.kind, codexRead.kind]).toEqual(['other', 'execute']);
    const input = { slug: 'capabilities/charge', path: 'src/charge.ts', body: 'Charges a card.' };
    const written = { kind: 'write', name: 'capabilities/charge' };
    expect(turnToolFact(claude('patch_concept', input), ROOT)).toEqual(written);
    expect(turnToolFact(codex('patch_concept', input), ROOT)).toEqual(written);
  });

  it('reads a call that writes several concepts as written', () => {
    const input = { concepts: [{ slug: 'capabilities/a' }, { slug: 'capabilities/b' }] };
    for (const event of [claude('add_concepts', input), codex('add_concepts', input)]) expect(turnToolFact(event, ROOT)).toMatchObject({ kind: 'write' });
  });

  it('counts the recorded Atlas reads as nothing', () => {
    expect(turnToolFact(claude('get_concepts', claudeRead.rawInput), ROOT)).toBeNull();
    expect(turnToolFact(eventOf(codexRead, String(codexRead.title), codexRead.rawInput), ROOT)).toBeNull();
  });

  it("never takes another server's tool of the same name for a concept write", () => {
    const input = { slug: 'capabilities/charge' };
    expect(turnToolFact(claude('patch_concept', input, 'notes'), ROOT)).toBeNull();
    expect(turnToolFact(codex('patch_concept', input, 'notes'), ROOT)).not.toMatchObject({ kind: 'write' });
  });

  it('counts a failed write as nothing', () => {
    for (const event of [claude('patch_concept', { slug: 'a' }), codex('patch_concept', { slug: 'a' })]) {
      expect(turnToolFact({ ...event, status: 'failed' }, ROOT)).toBeNull();
    }
  });
});
