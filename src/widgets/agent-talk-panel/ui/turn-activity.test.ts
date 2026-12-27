import { describe, expect, it } from 'vitest';

import type { TalkEvent } from '@/features/agent-talk';

import { turnActivity } from './turn-activity';

const user: TalkEvent = { kind: 'user', id: 'u1', text: 'Fill the code locations' };
const tool = (id: string, title: string, toolKind: string, status: string, rawInput?: unknown, rawOutput?: unknown): TalkEvent => ({
  kind: 'tool',
  id,
  title,
  toolKind,
  status,
  rawInput,
  rawOutput,
});
const mcpText = (result: unknown) => [{ type: 'text', text: JSON.stringify(result) }];
const NOTHING_WRITTEN = { concepts: 0, relations: 0 };

describe('turnActivity', () => {
  it('reads a turn with nothing reported yet as thinking', () => {
    expect(turnActivity([user], 0, 'atlas-vault', true)).toEqual({ kind: 'thinking', label: null, target: null, written: NOTHING_WRITTEN });
  });

  it('names the open call and its target', () => {
    const events = [
      user,
      tool('t1', 'mcp__atlas-vault__list_concepts', 'read', 'completed'),
      tool('t2', 'mcp__atlas-vault__read_source', 'read', 'in_progress', { path: 'src/views/home/ui/HomePage.tsx' }),
    ];
    const activity = turnActivity(events, 0, 'atlas-vault', true);
    expect(activity.kind).toBe('reading');
    expect(activity.label).toEqual({ kind: 'known', text: 'readSource' });
    expect(activity.target).toContain('HomePage.tsx');
  });

  it('reads a kind or a tool it does not know as unknown, also when every object has that name', () => {
    expect(turnActivity([user, tool('t1', 'Look', 'constructor', 'in_progress')], 0, 'atlas-vault', true).kind).toBe('thinking');
    const label = turnActivity([user, tool('t1', 'mcp__atlas-vault__constructor', 'other', 'in_progress')], 0, 'atlas-vault', true).label;
    expect(label).toEqual({ kind: 'raw', text: 'constructor' });
  });

  it("words a file tool by its act and names the file once, before and after the path arrives", () => {
    const labelOf = (title: string, kind: string, rawInput?: Record<string, unknown>) => {
      const { label, target } = turnActivity([user, tool('t1', title, kind, 'in_progress', rawInput)], 0, 'atlas-vault', true);
      return { label, target };
    };
    const read = { kind: 'kind', text: 'read' };
    expect(labelOf('Read File', 'read')).toEqual({ label: read, target: null });
    expect(labelOf('Read /repo/src/refund.ts', 'read', { file_path: '/repo/src/refund.ts' })).toMatchObject({ label: read, target: 'src/refund.ts' });
    expect(labelOf('Read the rules', 'read').label).toEqual({ kind: 'raw', text: 'Read the rules' });
  });

  it('names a command call by its act and shows the command once', () => {
    const rawInput = { command: '/bin/zsh -lc "rg --files src"' };
    const activity = turnActivity([user, tool('t1', 'rg --files src', 'execute', 'in_progress', rawInput)], 0, 'atlas-vault', true);
    expect(activity).toMatchObject({ kind: 'running', label: { kind: 'kind', text: 'execute' }, target: 'rg --files src' });
  });

  it('reads a dotted vault call reported as a command as the read it is', () => {
    const rawInput = { server: 'atlas-vault', tool: 'get_concept', arguments: { slug: 'domains/map' } };
    const activity = turnActivity([user, tool('t1', 'mcp.atlas-vault.get_concept', 'execute', 'in_progress', rawInput)], 0, 'atlas-vault', true);
    expect(activity.kind).toBe('reading');
    expect(activity.label).toEqual({ kind: 'known', text: 'read' });
    expect(activity.target).toBe('domains/map');
  });

  it.each([
    ['mcp__atlas-vault__validate_vault', 'other', 'searching'],
    ['mcp__atlas-vault__patch_concept', 'other', 'writing'],
    ['mcp__atlas-vault__delete_concept', 'other', 'writing'],
    ['Edit', 'edit', 'writing'],
    ['Grep', 'search', 'searching'],
    ['Terminal', 'execute', 'running'],
    ['mcp__other__do_thing', 'other', 'thinking'],
  ])('acts an open %s call (%s) as %s', (title, toolKind, kind) => {
    expect(turnActivity([user, tool('t1', title, toolKind, 'pending')], 0, 'atlas-vault', true).kind).toBe(kind);
  });

  it('is answering while answer text arrives after the last settled call, and ignores earlier turns', () => {
    const events: TalkEvent[] = [
      { kind: 'user', id: 'u0', text: 'Earlier' },
      tool('t0', 'Edit', 'edit', 'in_progress'),
      user,
      tool('t1', 'Grep', 'search', 'completed'),
      { kind: 'agent', id: 'a1', text: 'Here is what I found.' },
    ];
    expect(turnActivity(events, 2, 'atlas-vault', true)).toEqual({ kind: 'answering', label: null, target: null, written: NOTHING_WRITTEN });
  });

  it('goes back to thinking when the agent said something and then went quiet', () => {
    const events: TalkEvent[] = [user, { kind: 'agent', id: 'a1', text: 'I will read the map first.' }];
    expect(turnActivity(events, 0, 'atlas-vault', false).kind).toBe('thinking');
  });

  it('counts the concepts and relations finished writes report as written, and only those rows', () => {
    const events: TalkEvent[] = [
      user,
      tool('t1', 'mcp__atlas-vault__add_concepts', 'other', 'completed', undefined, mcpText({
        concepts: [
          { slug: 'capabilities/a', ok: true, changed: true },
          { slug: 'capabilities/b', ok: true, changed: true },
          { slug: 'capabilities/c', ok: false, error: 'already exists' },
        ],
      })),
      tool('t2', 'mcp__atlas-vault__patch_concept', 'other', 'completed', undefined, { ok: true, slug: 'domains/map', changed: true }),
      tool('t3', 'mcp.atlas-vault.add_relations', 'execute', 'completed',
        { server: 'atlas-vault', tool: 'add_relations', arguments: { relations: [] } },
        { result: { content: mcpText({ relations: [{ ok: true, changed: true }, { ok: true, changed: false, alreadyExists: true }] }) } }),
      tool('t4', 'mcp__atlas-vault__add_relation', 'other', 'failed', undefined, mcpText({ ok: true, changed: true })),
      tool('t5', 'mcp__atlas-vault__delete_concept', 'other', 'completed', undefined, { ok: true, changed: true }),
      tool('t6', 'mcp__other__add_concept', 'other', 'completed', undefined, { ok: true, changed: true }),
      tool('t7', 'mcp__atlas-vault__add_concept', 'other', 'completed', undefined, { isError: true, content: mcpText({ ok: true, changed: true }) }),
    ];
    expect(turnActivity(events, 0, 'atlas-vault', true).written).toEqual({ concepts: 3, relations: 1 });
  });

  it('reads remove_relation with replaceWith as a replacement and rename_concept with newKind as a kind change, by the call\'s own arguments', () => {
    const replace = { from: 'capabilities/a', to: 'elements/x', type: 'depends_on', replaceWith: { to: 'elements/y', type: 'depends_on' }, confirm: true };
    const events: TalkEvent[] = [
      user,
      tool('t1', 'mcp__atlas-vault__remove_relation', 'other', 'completed', replace, { ok: true, changed: true, from: 'capabilities/a', to: 'elements/y', type: 'depends_on' }),
      tool('t2', 'mcp__atlas-vault__remove_relation', 'other', 'completed', { from: 'capabilities/a', to: 'elements/z', type: 'depends_on', confirm: true }, { ok: true, changed: true, from: 'capabilities/a', to: 'elements/z', type: 'depends_on' }),
      tool('t3', 'mcp.atlas-vault.rename_concept', 'execute', 'completed',
        { server: 'atlas-vault', tool: 'rename_concept', arguments: { oldSlug: 'elements/rules', newKind: 'capability', domain: 'domains/billing', confirm: true } },
        { ok: true, slug: 'capabilities/rules', changed: true }),
    ];
    expect(turnActivity(events, 0, 'atlas-vault', true).written).toEqual({ concepts: 1, relations: 1 });
    const open = [user, tool('t4', 'mcp__atlas-vault__remove_relation', 'other', 'in_progress', replace)];
    expect(turnActivity(open, 0, 'atlas-vault', true)).toMatchObject({ kind: 'writing', label: { kind: 'known', text: 'replaceRelation' } });
    const kindOpen = [user, tool('t5', 'mcp__atlas-vault__rename_concept', 'other', 'in_progress', { oldSlug: 'a', newKind: 'element' })];
    expect(turnActivity(kindOpen, 0, 'atlas-vault', true).label).toEqual({ kind: 'known', text: 'reclassifyNode' });
  });

  it('counts writes and names the call when Codex titles it server-colon-tool', () => {
    const events: TalkEvent[] = [
      user,
      tool('t1', 'atlas-vault: add_concepts', 'execute', 'completed',
        { server: 'atlas-vault', tool: 'add_concepts', arguments: { concepts: [] } },
        { result: { content: mcpText({ concepts: [{ slug: 'domains/a', ok: true, changed: true }, { slug: 'domains/b', ok: true, changed: true }] }) }, error: null }),
      tool('t2', 'atlas-vault: analyze_repo_structure', 'execute', 'in_progress',
        { server: 'atlas-vault', tool: 'analyze_repo_structure', arguments: {} }),
    ];
    const activity = turnActivity(events, 0, 'atlas-vault', true);
    expect(activity.written).toEqual({ concepts: 2, relations: 0 });
    expect(activity.label?.kind, 'the raw server-colon title reached the screen').toBe('known');
  });

  it('counts a concept once when the turn writes it again', () => {
    const events: TalkEvent[] = [
      user,
      tool('t1', 'mcp__atlas-vault__add_concepts', 'other', 'completed', undefined, mcpText({
        concepts: [{ slug: 'capabilities/a', ok: true, changed: true }, { slug: 'capabilities/b', ok: true, changed: true }],
      })),
      tool('t2', 'mcp__atlas-vault__patch_concept', 'other', 'completed', undefined, { ok: true, slug: 'capabilities/a', changed: true }),
      tool('t3', 'mcp__atlas-vault__patch_concept', 'other', 'completed', undefined, { ok: true, slug: 'capabilities/a', changed: true }),
    ];
    expect(turnActivity(events, 0, 'atlas-vault', true).written).toEqual({ concepts: 2, relations: 0 });
  });

  it('counts nothing for a write still open or one whose answer was too large to keep', () => {
    const events: TalkEvent[] = [
      user,
      tool('t1', 'mcp__atlas-vault__add_concept', 'other', 'in_progress', undefined, { ok: true, changed: true }),
      tool('t2', 'mcp__atlas-vault__add_concepts', 'other', 'completed', undefined, { preview: 'tool-output', chars: 70_000, hash: 'h' }),
    ];
    expect(turnActivity(events, 0, 'atlas-vault', true).written).toEqual(NOTHING_WRITTEN);
  });

  describe('a first-map turn read as four steps', () => {
    const firstMap: TalkEvent = { kind: 'user', id: 'u2', text: 'Build a first map of /repo (the vault sits inside it, at /repo/atlas).\n\nRead the code.' };
    const written = (id: string, name: string, rows: unknown) =>
      tool(id, `mcp__atlas-vault__${name}`, 'other', 'completed', undefined, mcpText(rows));

    it('steps from reading to concepts, relations and finishing only on the calls the agent made', () => {
      const reading = [firstMap, tool('t1', 'mcp__atlas-vault__analyze_repo_structure', 'other', 'in_progress')];
      expect(turnActivity(reading, 0, 'atlas-vault', true).buildStep).toBe(1);
      const concepts = [...reading, written('t2', 'add_concepts', { concepts: [{ slug: 'domains/a', ok: true, changed: true }] })];
      expect(turnActivity(concepts, 0, 'atlas-vault', true).buildStep).toBe(2);
      const relations = [...concepts, written('t3', 'add_relations', { relations: [{ ok: true, changed: true }] })];
      expect(turnActivity(relations, 0, 'atlas-vault', true).buildStep).toBe(3);
      const checkBetween = [...relations, tool('t4', 'mcp__atlas-vault__validate_vault', 'other', 'completed'), written('t5', 'add_concepts', { concepts: [{ slug: 'domains/b', ok: true, changed: true }] })];
      expect(turnActivity(checkBetween, 0, 'atlas-vault', true).buildStep, 'a later concept write moved the build backwards').toBe(3);
      const finishing = [...checkBetween, tool('t6', 'mcp__atlas-vault__finalize_project_meaning', 'other', 'in_progress')];
      expect(turnActivity(finishing, 0, 'atlas-vault', true).buildStep).toBe(4);
    });

    it('gives any other turn no steps', () => {
      expect(turnActivity([user], 0, 'atlas-vault', true).buildStep).toBeUndefined();
    });
  });
});
