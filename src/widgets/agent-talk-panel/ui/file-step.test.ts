import { describe, expect, it } from 'vitest';

import type { TalkEvent } from '@/features/agent-talk';

import { fileStepOf } from './file-step';

const FOLDER = '/work/refunds';
const call = (title: string, toolKind: string, fields: Partial<Extract<TalkEvent, { kind: 'tool' }>> = {}) =>
  fileStepOf({ kind: 'tool', id: title, title, toolKind, status: 'completed', ...fields }, FOLDER);
const claude = (title: string, kind: string, file: string) => call(title, kind, { rawInput: { file_path: `${FOLDER}/${file}` } });

describe('fileStepOf', () => {
  it("names Claude's file tools by what they did to which file", () => {
    expect(claude('Write wiki/a.md', 'edit', 'wiki/a.md')).toEqual({ act: 'write', object: 'page', path: 'wiki/a.md' });
    expect(claude('Edit wiki/a.md', 'edit', 'wiki/a.md')).toEqual({ act: 'change', object: 'page', path: 'wiki/a.md' });
    expect(claude('Read wiki/a.md (1 - 40)', 'read', 'wiki/a.md')).toEqual({ act: 'read', object: 'page', path: 'wiki/a.md' });
    expect(claude('Read sources/plan.docx', 'read', 'sources/plan.docx')?.object).toBe('source');
    expect(claude('Write notes.md', 'edit', 'notes.md')?.object).toBe('file');
  });

  it("reads Codex's file from the call's locations, which is all it sends", () => {
    expect(call("Read file 'sources/plan.md'", 'read', { locations: [{ path: `${FOLDER}/sources/plan.md`, line: null }] }))
      .toEqual({ act: 'read', object: 'source', path: 'sources/plan.md' });
    // A started edit names no file until something else does.
    expect(call('Editing files', 'edit')).toEqual({ act: 'change', object: 'file', path: null });
  });

  it('takes the Atlas read of an original as one too', () => {
    expect(call('mcp__atlas-vault__read_source', 'other', { rawInput: { path: 'sources/plan.docx' } }))
      .toEqual({ act: 'read', object: 'source', path: 'sources/plan.docx' });
  });

  it("leaves a command, a search, an Atlas map tool and another server's tool as they are", () => {
    expect(call('cat sources/a.md', 'read', { rawInput: { command: 'cat sources/a.md' } })).toBeNull();
    expect(call('Grep', 'search')).toBeNull();
    expect(call('mcp__atlas-vault__get_concept', 'read', { rawInput: { slug: 'a' } })).toBeNull();
    expect(call('mcp__other__read', 'read', { rawInput: { path: 'wiki/a.md' } })).toBeNull();
  });

  it('claims nothing about a file outside the folder, and does not call the wiki’s own files pages', () => {
    expect(call('Read', 'read', { rawInput: { file_path: '/elsewhere/wiki/a.md' } })).toBeNull();
    expect(claude('Edit wiki/_log.md', 'edit', 'wiki/_log.md')?.object).toBe('file');
  });
});
