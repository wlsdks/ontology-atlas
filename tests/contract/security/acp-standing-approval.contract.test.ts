import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { BUDGETED_REMOVAL_WRITES, STANDING_APPROVAL_ATLAS_WRITES, standingApproval } from '@/features/acp-session/model/permissions/standing-approval';

import { serverRegistry } from '../server-session/tool-surface';

/**
 * The Atlas writes a map build makes apply without a card; deleting and merging concepts pass only
 * within a turn's removal budget. The server's generated tool surface is the authority for what is
 * a write; the two lists are the write rules' decision.
 */
const BUDGETED = ['delete_concept', 'merge_concepts'];

const ROOT = join(import.meta.dirname, '..', '..', '..');
const surface = JSON.parse(readFileSync(join(ROOT, 'docs/.generated/mcp-surface.json'), 'utf8')) as {
  mcp: { tools: Array<{ name: string; mode: 'read' | 'write' }> };
};
// A retired write is out of tools/list but still answered, so an approval naming it stays valid.
const registry = serverRegistry();
const retiredWrites = registry.retiredTools.map((tool) => tool.name).filter((name) => !registry.readTools.includes(name));
const serverWrites = [
  ...surface.mcp.tools.filter((tool) => tool.mode === 'write').map((tool) => tool.name),
  ...retiredWrites,
];

describe('the writes that apply without a card, against the Atlas server surface', () => {
  it('names only tools the server registers as writes', () => {
    expect(serverWrites.length).toBeGreaterThan(10);
    for (const tool of [...STANDING_APPROVAL_ATLAS_WRITES, ...BUDGETED_REMOVAL_WRITES]) expect(serverWrites, tool).toContain(tool);
  });

  it('counts every removal against the turn budget instead of letting it pass freely', () => {
    expect([...BUDGETED_REMOVAL_WRITES].sort()).toEqual(BUDGETED);
    for (const tool of BUDGETED) expect([...STANDING_APPROVAL_ATLAS_WRITES], tool).not.toContain(tool);
  });

  it('keeps absorb_document on the card: it rewrites the repository instruction file outside the vault', () => {
    expect(serverWrites).toContain('absorb_document');
    expect([...STANDING_APPROVAL_ATLAS_WRITES, ...BUDGETED_REMOVAL_WRITES]).not.toContain('absorb_document');
  });

  it('answers with whichever option is allow_once, wherever it sits and whatever its id', () => {
    const request = {
      title: 'mcp__atlas-vault__add_concept', toolCallId: 'call-1', toolName: 'mcp__atlas-vault__add_concept',
      toolKind: 'other', filePath: null, rawInput: {}, reviewKind: 'ontology-write' as const,
      options: [
        { optionId: 'yes-and-remember', kind: 'allow_always', name: 'Yes, always' },
        { optionId: 'no', kind: 'reject_once', name: 'No' },
        { optionId: 'opaque-7f3a', kind: 'allow_once', name: 'Yes' },
      ],
    };
    const context = { enabled: true, vaultRoot: '/vault', vaultMcpServerName: 'atlas-vault' };
    expect(standingApproval(request, context)?.optionId).toBe('opaque-7f3a');
  });
});
