import { describe, expect, it } from 'vitest';

import { bundledServerLaunch } from '@/shared/config';

import { buildVaultMcpConfigJson } from './agent-mcp-config';
import { readMcpJson, shownEntryOf, withoutAtlasEntry } from './mcp-json-entry';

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

describe('a file with a byte order mark, or one that names the entry twice', () => {
  it('keeps the mark and takes the entry out', () => {
    expect(withoutAtlasEntry(`\uFEFF{"mcpServers":{${ATLAS},"b":{}}}`)).toBe('\uFEFF{"mcpServers":{"b":{}}}');
    expect(withoutAtlasEntry(`\uFEFF{"mcpServers":{${ATLAS}}}`)).toBeNull();
    expect(readMcpJson(`\uFEFF{"mcpServers":{${ATLAS}}}`).entry).toMatchObject({ alone: true, blocked: null });
  });

  it.each([
    ['the entry', `{"mcpServers":{${ATLAS},${ATLAS}}}`],
    ['the servers', `{"mcpServers":{${ATLAS}},"mcpServers":{${ATLAS}}}`],
  ])('says so before the press and in the refusal when %s stands twice', (_what, raw) => {
    expect(readMcpJson(raw).entry?.blocked).toBe('mcp-entry-twice');
    expect(() => withoutAtlasEntry(raw)).toThrow(expect.objectContaining({ code: 'mcp-entry-twice' }));
  });
});

describe('readMcpJson', () => {
  it('tells a readable config without the entry from an empty one and one that cannot be read', () => {
    expect(readMcpJson('{"mcpServers":{"other":{}}}')).toEqual({ empty: false, lacksEntry: true, entry: null });
    expect(readMcpJson('{"note":1}')).toEqual({ empty: false, lacksEntry: true, entry: null });
    for (const raw of ['{}', ' {"mcpServers": {}}\n']) expect(readMcpJson(raw)).toEqual({ empty: true, lacksEntry: false, entry: null });
    for (const raw of ['{"mcpServers":', '[]', null]) expect(readMcpJson(raw)).toEqual({ empty: false, lacksEntry: false, entry: null });
  });

  it('shows the entry on disk with the names in env and none of its values', () => {
    const entry = { command: '/mine/ontology-atlas-mcp', args: [], timeout: 30000, headers: { Authorization: 'Bearer s3cret' }, env: { OATLAS_VAULT: '.', TOKEN: 's3cret' } };
    const read = readMcpJson(JSON.stringify({ mcpServers: { 'ontology-atlas': entry, other: {} } })).entry!;
    expect(read.shown).toBe(shownEntryOf(entry));
    expect(read.alone).toBe(false);
    for (const word of ['/mine/ontology-atlas-mcp', '30000', 'TOKEN', 'headers']) expect(read.shown).toContain(word);
    expect(read.shown).not.toContain('s3cret');
  });
});
