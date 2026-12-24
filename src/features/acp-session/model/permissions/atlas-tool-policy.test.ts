import { describe, expect, it } from 'vitest';

import surface from '../../../../../docs/.generated/mcp-surface.json';
import { atlasToolMode } from './atlas-tool-policy';

type SurfaceTool = { name: string; mode: 'read' | 'write' };

const tools = ((surface as { mcp?: { tools?: SurfaceTool[] } }).mcp?.tools ?? []);

describe('ACP Atlas tool policy: the generated MCP surface is canonical', () => {
  it('classifies every registered tool exactly as the tools/list read/write annotation does', () => {
    expect(tools.length).toBeGreaterThan(20);
    for (const tool of tools) {
      expect(
        atlasToolMode(`mcp__atlas-vault__${tool.name}`, 'atlas-vault'),
        tool.name,
      ).toBe(tool.mode);
    }
  });

  it('closes to write on an unknown new tool of our server and classifies no other server tool', () => {
    expect(atlasToolMode('mcp__atlas-vault__future_tool', 'atlas-vault')).toBe('write');
    expect(atlasToolMode('mcp__other__list_concepts', 'atlas-vault')).toBeNull();
    // A read name, because a read is what passes without a card: our name must match whole, not as a prefix.
    expect(atlasToolMode('mcp__atlas-vault-evil__list_concepts', 'atlas-vault')).toBeNull();
  });
});
