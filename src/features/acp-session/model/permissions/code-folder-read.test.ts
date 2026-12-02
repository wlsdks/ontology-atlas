import { describe, expect, it } from 'vitest';

import { isCodeFolderLookup } from './code-folder-read';
import type { AcpPermissionRequest } from './permission-request';

const FILE = '/code/src/app.ts';
const FOLDER = '/code';
const SERVER = 'atlas-vault';

function request(overrides: Partial<AcpPermissionRequest> = {}): AcpPermissionRequest {
  return {
    title: null,
    toolCallId: 'call-1',
    toolName: 'Read',
    toolKind: 'read',
    filePath: FILE,
    rawInput: { file_path: FILE, offset: 1, limit: 200 },
    reviewKind: 'permission',
    pathVerdict: 'allow-inside-code-folder',
    options: [{ optionId: 'allow', kind: 'allow_once', name: 'Allow' }],
    ...overrides,
  };
}

function search(rawInput: Record<string, unknown>, toolName = 'Grep'): AcpPermissionRequest {
  return request({ toolName, toolKind: 'search', filePath: FOLDER, rawInput: { path: FOLDER, ...rawInput } });
}

describe('a code-folder lookup the turn may allow without a card', () => {
  it('passes a plain read of the judged file', () => {
    expect(isCodeFolderLookup(request(), SERVER)).toBe(true);
  });

  it.each<[string, AcpPermissionRequest]>([
    ['a content search with flags', search({ pattern: 'createSession\\(', glob: '*.js', '-n': true, head_limit: 50 })],
    ['a name search with a relative pattern', search({ pattern: '**/*.ts' }, 'Glob')],
    ['a name search in a dot folder of the project', search({ pattern: '.github/workflows/*.yml' }, 'Glob')],
    ['a content search whose regex mentions a dot file', search({ pattern: '\\.env|api_key', glob: '*.js' })],
  ])('passes %s inside the judged folder', (_name, lookup) => {
    expect(isCodeFolderLookup(lookup, SERVER)).toBe(true);
  });

  it('passes a read of this vault server on the code folder', () => {
    const atlasRead = request({
      toolName: `mcp__${SERVER}__analyze_repo_structure`,
      toolKind: 'other',
      filePath: FOLDER,
      rawInput: { rootPath: FOLDER, sourceReads: [{ path: 'index.js', symbol: 'session' }] },
    });
    expect(isCodeFolderLookup(atlasRead, SERVER)).toBe(true);
  });

  it.each<[string, AcpPermissionRequest]>([
    ['a search whose pattern names its own root', search({ pattern: '/Users/me/.ssh/*' }, 'Glob')],
    ['a search whose pattern climbs out', search({ pattern: '../other/**' }, 'Glob')],
    ['a search whose pattern starts at home', search({ pattern: '~/.aws/*' }, 'Glob')],
    ['a search with a nested argument', search({ pattern: 'x', options: { path: '/etc' } })],
    ['a search with a format character', search({ pattern: 'x\u200b' })],
    ['a content search filtered to an env file', search({ pattern: 'KEY', glob: '.env' })],
    ['a name search for any dot file', search({ pattern: '**/.*' }, 'Glob')],
    ['a name search in the Git folder', search({ pattern: '.git/**' }, 'Glob')],
    ['a content search filtered to a nested dot file', search({ pattern: 'KEY', glob: '**/.env*' })],
    ['a content search filtered by a brace naming a dot file', search({ pattern: 'KEY', glob: '*.{js,.env}' })],
    ['a name search for a dot folder', search({ pattern: 'config/.aws/*' }, 'Glob')],
    ['a name search for a secret word', search({ pattern: '**/*secret*' }, 'Glob')],
    ['a name search for a key file', search({ pattern: '**/deploy_key' }, 'Glob')],
    ['a content search filtered to env files', search({ pattern: 'KEY', glob: '*.env' })],
    ['an edit', request({ toolKind: 'edit' })],
    ['a command with file arguments', request({ toolKind: 'execute' })],
    ['an unknown kind', request({ toolKind: null })],
    ['a write tool of this vault server', request({ toolName: `mcp__${SERVER}__add_concepts` })],
    ['a read tool of another server', request({ toolName: 'mcp__other__get_concept' })],
    ['a path Rust did not judge inside the code folder', request({ pathVerdict: 'ask' })],
    ['an unjudged path', request({ pathVerdict: undefined })],
    ['a second path argument to a read', request({ rawInput: { file_path: FILE, path: '/code/.env' } })],
    ['a pattern beside a read path', request({ rawInput: { file_path: FILE, pattern: '**/*' } })],
    ['a nested argument to a read', request({ rawInput: { file_path: FILE, options: { path: '/etc' } } })],
    ['a path with trailing white space', request({ filePath: `${FILE} `, rawInput: { file_path: `${FILE} ` } })],
    ['a path with a format character', request({ filePath: `${FILE}\u200b`, rawInput: { file_path: `${FILE}\u200b` } })],
    ['no path argument at all', request({ rawInput: {} })],
    ['an ontology write review', request({ reviewKind: 'ontology-write' })],
  ])('asks about %s', (_name, lookup) => {
    expect(isCodeFolderLookup(lookup, SERVER)).toBe(false);
  });

  it('passes a shell command Rust judged a read-only look inside the code folder', () => {
    const shell = request({ toolName: 'Bash', toolKind: 'execute', filePath: null, rawInput: { command: 'ls -la /code', description: 'List' } });
    expect(isCodeFolderLookup(shell, SERVER)).toBe(true);
  });

  it.each<[string, Record<string, unknown>, AcpPermissionRequest['pathVerdict']]>([
    ['a background run', { command: 'ls /code', run_in_background: true }, 'allow-inside-code-folder'],
    ['an argument beyond the plain ones', { command: 'ls /code', dangerouslyDisableSandbox: true }, 'allow-inside-code-folder'],
    ['a command Rust did not judge', { command: 'ls /code' }, 'ask'],
  ])('asks about a shell command with %s', (_name, rawInput, pathVerdict) => {
    const shell = request({ toolName: 'Bash', toolKind: 'execute', filePath: null, rawInput, pathVerdict });
    expect(isCodeFolderLookup(shell, SERVER)).toBe(false);
  });

  it('asks about every server tool when no vault server is wired', () => {
    expect(isCodeFolderLookup(request({ toolName: `mcp__${SERVER}__read_source` }), null)).toBe(false);
  });
});
