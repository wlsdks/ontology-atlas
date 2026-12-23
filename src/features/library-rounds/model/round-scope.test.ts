import { describe, expect, it } from 'vitest';

import { WIKI_PAGE_TEMPLATE } from '@/shared/lib/library/wiki-page-schema';
import { askTextCommand } from '@/tests/helpers/text-commands';

import type { RoundText } from './round-texts-protocol';
import { type ScopeInput, type ScopeRequest, judgeRoundScope, scopeNoteEffect } from './round-scope';

const VAULT = '/Users/probe/Ontology Atlas/launch';
const DRAFT = WIKI_PAGE_TEMPLATE.replace(/sources\/<file>/g, 'sources/plan.pdf');

function request(overrides: Partial<ScopeRequest> = {}): ScopeRequest {
  return {
    filePath: null,
    toolName: null,
    toolKind: null,
    rawInput: {},
    reviewKind: 'permission',
    ...overrides,
  };
}

/** What Rust says of the page a write would leave over `before`, as the runner asks it before judging. */
async function pageWrite(content: unknown, before: string | null, problems: { code: string }[] = []) {
  const text = String(content ?? '');
  const [read] = await askTextCommand<RoundText[]>('read_round_texts', { pages: [[text, before]] });
  return { path: 'wiki/plan.md', ok: problems.length === 0, problems, text, isDraft: read!.problem === null };
}

async function judge({ before = null, problems, ...overrides }: Partial<ScopeInput> & { request: ScopeRequest; before?: string | null; problems?: { code: string }[] }) {
  const { filePath, rawInput } = overrides.request;
  const broken = rawInput.content === 'broken' ? [{ code: 'section-order' }] : [];
  const page = filePath?.startsWith(`${VAULT}/wiki/`) ? { ...(await pageWrite(rawInput.content, before, problems ?? broken)), path: filePath.slice(VAULT.length + 1) } : null;
  return judgeRoundScope({
    round: { kind: 'consistency', onStale: 'redraft' },
    vaultRoot: VAULT,
    vaultServerName: 'atlas-vault',
    atlasToolMode: (toolName, server) => {
      if (!toolName?.startsWith(`mcp__${server}__`)) return null;
      return toolName.endsWith('get_concept') ? 'read' : 'write';
    },
    judgeWrite: () => page,
    ...overrides,
  });
}

const service = { kind: 'service' as const, connectorName: 'confluence' };
const ontology = { kind: 'ontology' as const };

describe('round scope', () => {
  it('never lets a round write the ontology', async () => {
    expect((await judge({ request: request({ reviewKind: 'ontology-write', toolName: 'mcp__atlas-vault__add_concept' }) })))
      .toEqual({ decision: 'reject', reason: 'mcp__atlas-vault__add_concept' });
    expect((await judge({ request: request({ toolName: 'mcp__atlas-vault__add_concept' }) })))
      .toEqual({ decision: 'reject', reason: 'mcp__atlas-vault__add_concept' });
    const page = { filePath: `${VAULT}/wiki/plan.md`, toolName: 'Edit', toolKind: 'edit', rawInput: { content: DRAFT } };
    expect((await judge({ request: request(page) })).decision).toBe('allow');
    expect((await judge({ request: request({ ...page, reviewKind: 'ontology-write' }) }))).toEqual({ decision: 'reject', reason: 'Edit' });
  });

  it('allows the vault server\'s read tools for either kind', async () => {
    const req = request({ toolName: 'mcp__atlas-vault__get_concept', toolKind: 'other' });
    expect((await judge({ request: req })).decision).toBe('allow');
    expect((await judge({ request: req, round: service })).decision).toBe('allow');
  });

  it('allows the round\'s own connector unless the adapter says the call mutates', async () => {
    const search = request({ toolName: 'mcp__confluence__search', toolKind: 'other' });
    expect((await judge({ request: search, round: service }))).toEqual({ decision: 'allow', note: 'call mcp__confluence__search' });
    const unclassified = request({ toolName: 'mcp__confluence__get_page', toolKind: null });
    expect((await judge({ request: unclassified, round: service })).decision).toBe('allow');
    const mutate = request({ toolName: 'mcp__confluence__create_page', toolKind: 'edit' });
    expect((await judge({ request: mutate, round: service }))).toEqual({ decision: 'reject', reason: 'mcp__confluence__create_page' });
    const execute = request({ toolName: 'mcp__confluence__run', toolKind: 'execute' });
    expect((await judge({ request: execute, round: service })).decision).toBe('reject');
  });

  it('matches the connector by its whole name, separators and all', async () => {
    // A server name may contain `__`, so the whole prefix must match.
    const staging = { kind: 'service' as const, connectorName: 'notion__staging' };
    const search = request({ toolName: 'mcp__notion__staging__search', toolKind: 'other' });
    expect((await judge({ request: search, round: staging }))).toEqual({ decision: 'allow', note: 'call mcp__notion__staging__search' });
    // And a sibling connector is still somebody else's.
    expect((await judge({ request: request({ toolName: 'mcp__notion__search', toolKind: 'other' }), round: staging })).decision).toBe('reject');
  });

  it('refuses any other connector, and a connector for a consistency round', async () => {
    const other = request({ toolName: 'mcp__notion__search', toolKind: 'other' });
    expect((await judge({ request: other, round: service }))).toEqual({ decision: 'reject', reason: 'mcp__notion__search' });
    const own = request({ toolName: 'mcp__confluence__search', toolKind: 'other' });
    expect((await judge({ request: own })).decision).toBe('reject');
  });

  it('allows reads inside the folder and refuses anything outside it', async () => {
    expect((await judge({ request: request({ filePath: `${VAULT}/sources/plan.md`, toolKind: 'read' }) })))
      .toEqual({ decision: 'allow', note: 'read sources/plan.md' });
    expect((await judge({ request: request({ filePath: `${VAULT}/wiki`, toolKind: 'search' }) })).decision).toBe('allow');
    expect((await judge({ request: request({ filePath: '/Users/probe/other/plan.md', toolKind: 'read' }) })))
      .toEqual({ decision: 'reject', reason: '/Users/probe/other/plan.md' });
    expect((await judge({ request: request({ filePath: `${VAULT}/../secrets.md`, toolKind: 'read' }) })).decision).toBe('reject');
    expect((await judge({ request: request({ filePath: `${VAULT}x/plan.md`, toolKind: 'read' }) })).decision).toBe('reject');
  });

  it('writes a wiki page only when the page judge accepts it, for either kind', async () => {
    const fits = request({ filePath: `${VAULT}/wiki/plan.md`, toolKind: 'edit', rawInput: { content: DRAFT } });
    expect((await judge({ request: fits }))).toEqual({ decision: 'allow', note: 'write wiki/plan.md', wrote: { path: 'wiki/plan.md', text: DRAFT } });
    expect((await judge({ request: fits, round: service })).decision).toBe('allow');
    const broken = request({ filePath: `${VAULT}/wiki/plan.md`, toolKind: 'edit', rawInput: { content: 'broken' } });
    expect((await judge({ request: broken }))).toEqual({ decision: 'reject', reason: 'wiki/plan.md' });
  });

  it('writes a page only as a draft, because no person reviewed what a pass wrote', async () => {
    const page = (content: string) => request({ filePath: `${VAULT}/wiki/plan.md`, toolKind: 'edit', rawInput: { content } });
    const reviewed = page(DRAFT.replace('status: draft', 'status: reviewed'));
    expect((await judge({ request: reviewed }))).toEqual({ decision: 'reject', reason: 'wiki/plan.md' });
    expect((await judge({ request: reviewed, round: service }))).toEqual({ decision: 'reject', reason: 'wiki/plan.md' });
    expect((await judge({ request: page(DRAFT.replace('status: draft\n', '')) })).decision).toBe('reject');
    expect((await judge({ request: page(DRAFT.replace('title:', 'status: reviewed\ntitle:')) })).decision).toBe('reject');
    expect((await judge({ request: page(DRAFT.replace('status: draft', 'status: draft\ndescribes: [capabilities/checkout]')) })).decision).toBe('reject');
  });

  it('carries the links to concepts a page already had, even one whose concept has gone, and adds none', async () => {
    const linked = DRAFT.replace('status: draft', 'status: draft\ndescribes:\n  - capabilities/checkout');
    const revised = linked.replace('## Summary\n', '## Summary\n\nRevised.\n');
    const page = (content: string) => request({ filePath: `${VAULT}/wiki/plan.md`, toolKind: 'edit', rawInput: { content } });
    expect((await judge({ request: page(revised), before: linked })).decision).toBe('allow');
    const gone = [{ code: 'describes-target-missing' }];
    expect((await judge({ request: page(revised), before: linked, problems: gone })).decision).toBe('allow');
    expect((await judge({ request: page(revised), before: DRAFT, problems: gone })).decision).toBe('reject');
    expect((await judge({ request: page(revised), before: linked, problems: [...gone, { code: 'uncited-fact' }] })).decision).toBe('reject');
    const added = revised.replace('  - capabilities/checkout', '  - capabilities/checkout\n  - capabilities/login');
    expect((await judge({ request: page(added), before: linked })).decision).toBe('reject');
  });

  it('never writes a path that belongs to an ontology node, under wiki/ or sources/', async () => {
    const node = (relative: string) => relative === 'wiki/checkout.md' || relative === 'sources/pricing.md';
    for (const path of ['wiki/checkout.md', 'sources/pricing.md']) {
      const write = request({ filePath: `${VAULT}/${path}`, toolKind: 'edit', rawInput: { content: DRAFT } });
      expect((await judge({ request: write, round: service, node }))).toEqual({ decision: 'reject', reason: path });
    }
    const notes = request({ filePath: `${VAULT}/sources/notes.md`, toolKind: 'edit', rawInput: { content: '# Notes' } });
    expect((await judge({ request: notes, round: service, node })).decision).toBe('allow');
  });

  it('never writes through a link or into a folder the pass did not find as a real folder, under wiki/ or sources/', async () => {
    const unsafe = (relative: string) => relative.startsWith('wiki/escape') || relative.startsWith('sources/unseen/');
    for (const path of ['wiki/escape.md', 'sources/unseen/notes.md']) {
      const write = request({ filePath: `${VAULT}/${path}`, toolKind: 'edit', rawInput: { content: DRAFT } });
      expect((await judge({ request: write, round: service, unsafe }))).toEqual({ decision: 'reject', reason: path });
    }
    const notes = request({ filePath: `${VAULT}/sources/notes.md`, toolKind: 'edit', rawInput: { content: '# Notes' } });
    expect((await judge({ request: notes, round: service, unsafe })).decision).toBe('allow');
  });

  it('never writes retained answers or the wiki\'s furniture, under any spelling of their names', async () => {
    for (const path of ['wiki/answers/q-1.md', 'wiki/Answers/q-1.md', 'wiki/_log.md', 'wiki/notes/_draft.md', 'Wiki/plan.md']) {
      const write = request({ filePath: `${VAULT}/${path}`, toolKind: 'edit', rawInput: { content: DRAFT } });
      expect((await judge({ request: write, round: service }))).toEqual({ decision: 'reject', reason: path });
    }
  });

  it.each([ontology, { kind: 'recheck' as const }])('lets a $kind round read the folder but refuses the wiki draft another round may write', async (round) => {
    expect((await judge({
      round,
      request: request({ filePath: `${VAULT}/capabilities/x.md`, toolKind: 'read' }),
    })).decision).toBe('allow');
    expect((await judge({
      round,
      request: request({ filePath: `${VAULT}/wiki/plan.md`, toolKind: 'edit', rawInput: { content: DRAFT } }),
    }))).toEqual({ decision: 'reject', reason: 'wiki/plan.md' });
  });

  it('lets only a service round touch sources/, and never delete or move there', async () => {
    const write = request({ filePath: `${VAULT}/sources/plan.md`, toolKind: 'edit', rawInput: { content: '# Plan' } });
    expect((await judge({ request: write, round: service }))).toEqual({ decision: 'allow', note: 'write sources/plan.md', wrote: { path: 'sources/plan.md', text: null } });
    expect((await judge({ request: write }))).toEqual({ decision: 'reject', reason: 'sources/plan.md' });
    const remove = request({ filePath: `${VAULT}/sources/plan.md`, toolKind: 'delete' });
    expect((await judge({ request: remove, round: service })).decision).toBe('reject');
    const move = request({ filePath: `${VAULT}/sources/plan.md`, toolKind: 'move' });
    expect((await judge({ request: move, round: service })).decision).toBe('reject');
  });

  it('refuses a write anywhere else in the folder, and any execute', async () => {
    const node = request({ filePath: `${VAULT}/capabilities/x.md`, toolKind: 'edit', rawInput: { content: 'kind: capability' } });
    expect((await judge({ request: node, round: service }))).toEqual({ decision: 'reject', reason: 'capabilities/x.md' });
    const run = request({ filePath: `${VAULT}/sources/plan.md`, toolKind: 'execute' });
    expect((await judge({ request: run, round: service })).decision).toBe('reject');
    expect((await judge({ request: request({ toolName: 'Bash', toolKind: 'execute' }) })).decision).toBe('reject');
  });

  it('allows every connector the round\'s places name, and no other', async () => {
    /* One round's allow-list is the union of its places. */
    const both = { kind: 'service' as const, connectorNames: ['slack', 'confluence'] };
    expect((await judge({ request: request({ toolName: 'mcp__slack__search' }), round: both })))
      .toEqual({ decision: 'allow', note: 'call mcp__slack__search' });
    expect((await judge({ request: request({ toolName: 'mcp__confluence__search' }), round: both })))
      .toEqual({ decision: 'allow', note: 'call mcp__confluence__search' });
    expect((await judge({ request: request({ toolName: 'mcp__jira__search' }), round: both })))
      .toEqual({ decision: 'reject', reason: 'mcp__jira__search' });
    // A mutating call is still refused whichever of its places it belongs to.
    expect((await judge({ request: request({ toolName: 'mcp__slack__post_message', toolKind: 'edit' }), round: both })).decision)
      .toBe('reject');
  });

  it('a connector whose own name holds the separator owns its tools', async () => {
    const staging = { kind: 'service' as const, connectorNames: ['notion__staging'] };
    expect((await judge({ request: request({ toolName: 'mcp__notion__staging__search' }), round: staging })))
      .toEqual({ decision: 'allow', note: 'call mcp__notion__staging__search' });
    // And the shorter name is a different server, not this one.
    expect((await judge({ request: request({ toolName: 'mcp__notion__search' }), round: staging })).decision).toBe('reject');
  });

  it('a note names its effect first, so the ledger can list writes apart from reads', () => {
    expect(scopeNoteEffect('write wiki/plan.md')).toEqual({ effect: 'write', target: 'wiki/plan.md' });
    expect(scopeNoteEffect('call mcp__confluence__search')).toEqual({ effect: 'call', target: 'mcp__confluence__search' });
    expect(scopeNoteEffect('wiki/plan.md')).toBeNull();
  });
});
