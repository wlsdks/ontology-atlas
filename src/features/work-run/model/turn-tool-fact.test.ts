import { describe, expect, it } from 'vitest';

import { CLAUDE_HISTORY, CODEX_HISTORY } from '../../../../tests/fixtures/acp-session-load';
import surface from '../../../../src-tauri/crates/mcp-server/surface/tools.json';
import { beginTurnRun, finishTurnRun, turnToolFact, type TurnToolEvent } from './turn-run';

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

  it('counts a preview as neither written nor open, for every tool the server previews by default', () => {
    const previewing = surface
      .filter((tool) => (tool.inputSchema.properties as { confirm?: { description: string } }).confirm?.description.includes('default dry-run'))
      .map((tool) => tool.name);
    expect(previewing).toEqual(['remove_relation', 'rename_concept', 'merge_concepts', 'delete_concept', 'absorb_document']);
    const run = beginTurnRun({ id: 1, folder: 'f', folderName: 'f', owner: 'o', runtimeId: 'r', agent: 'a', door: 'compile', request: '', startedAt: 1 });
    for (const tool of previewing) {
      const preview = claude(tool, { slug: 'capabilities/a', confirm: false });
      expect(turnToolFact(claude(tool, { slug: 'capabilities/a' }), ROOT)).toBeNull();
      expect(turnToolFact(preview, ROOT)).toBeNull();
      expect(turnToolFact(codex(tool, { slug: 'capabilities/a', confirm: true }), ROOT)).toMatchObject({ kind: 'write' });
      const ended = finishTurnRun(run, { outcome: 'failed', events: [{ ...preview, status: 'failed' }], vaultRoot: ROOT }, 2, false);
      expect(ended).toMatchObject({ partial: [], beyond: false });
    }
  });

  it('counts a failed write as nothing', () => {
    for (const event of [claude('patch_concept', { slug: 'a' }), codex('patch_concept', { slug: 'a' })]) {
      expect(turnToolFact({ ...event, status: 'failed' }, ROOT)).toBeNull();
    }
  });
});
