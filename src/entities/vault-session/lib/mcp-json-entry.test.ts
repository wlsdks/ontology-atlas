import { describe, expect, it } from 'vitest';

import { bundledServerLaunch } from '@/shared/config';

import { buildVaultMcpConfigJson } from './agent-mcp-config';
import { lacksAtlasEntry, withoutAtlasEntry } from './mcp-json-entry';

const ATLAS = '"ontology-atlas": { "command": "/a \\"b\\" }", "args": [], "env": { "OATLAS_VAULT": "." } }';

describe('withoutAtlasEntry', () => {
  it('leaves nothing of the file Atlas wrote itself', () => {
    expect(withoutAtlasEntry(buildVaultMcpConfigJson(bundledServerLaunch('/Applications/A.app/ontology-atlas-mcp')))).toBeNull();
  });

  it.each([
    ['first', `{\n\t"mcpServers": {\n\t\t${ATLAS},\n\t\t"other": {"command":"x"}\n\t}\n}\n`, '{\n\t"mcpServers": {\n\t\t"other": {"command":"x"}\n\t}\n}\n'],
    ['in the middle', `{"mcpServers":{"a":{},  ${ATLAS},\r\n "b":[1, 2]}}`, '{"mcpServers":{"a":{},  "b":[1, 2]}}'],
    ['last', `{ "mcpServers": { "a": {"x": "}, {"} , ${ATLAS} } , "note": 1.0 }`, '{ "mcpServers": { "a": {"x": "}, {"} } , "note": 1.0 }'],
    ['alone beside another setting', `{"mcpServers": { ${ATLAS} }, "note": "kept"}`, '{"mcpServers": {}, "note": "kept"}'],
  ])('takes the entry out %s and keeps every other byte', (_where, raw, rest) => {
    expect(withoutAtlasEntry(raw)).toBe(rest);
    expect(() => JSON.parse(rest)).not.toThrow();
  });

  it.each([
    ['names no entry', '{"mcpServers":{"other":{}}}'],
    ['names it twice', `{"mcpServers":{${ATLAS},${ATLAS}}}`],
    ['names it outside the servers', `{${ATLAS}}`],
    ['is no JSON', '{"mcpServers":{'],
  ])('refuses a file that %s', (_why, raw) => {
    expect(() => withoutAtlasEntry(raw)).toThrow();
  });
});

describe('lacksAtlasEntry', () => {
  it('tells a readable config without the entry from one that cannot be read', () => {
    expect(lacksAtlasEntry('{"mcpServers":{"other":{}}}')).toBe(true);
    expect(lacksAtlasEntry('{}')).toBe(true);
    expect(lacksAtlasEntry(`{"mcpServers":{${ATLAS}}}`)).toBe(false);
    expect(lacksAtlasEntry('{"mcpServers":')).toBe(false);
    expect(lacksAtlasEntry(null)).toBe(false);
  });
});
