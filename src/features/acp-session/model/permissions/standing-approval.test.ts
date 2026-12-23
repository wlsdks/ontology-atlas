import { describe, expect, it } from 'vitest';

import { noteOpenedProject } from '@/shared/lib/vault-folder/project-vault-dir';

import type { AcpPermissionRequest } from './permission-request';
import { atlasReadStaysInOpenedFolders, standingApproval, type StandingApprovalContext } from './standing-approval';

const ON: StandingApprovalContext = { enabled: true, vaultRoot: '/Users/me/vault', vaultMcpServerName: 'atlas-vault' };
const OPTIONS = [
  { optionId: 'allow-once', kind: 'allow_once', name: 'Yes' },
  { optionId: 'allow-with-updates', kind: 'allow_always', name: 'Yes, allow all edits during this session' },
  { optionId: 'reject', kind: 'reject_once', name: 'No' },
];

function edit(overrides: Partial<AcpPermissionRequest> = {}): AcpPermissionRequest {
  return {
    title: 'Edit',
    toolCallId: 'call-1',
    toolName: 'Edit',
    toolKind: 'edit',
    filePath: '/Users/me/vault/capabilities/refund.md',
    rawInput: {},
    reviewKind: 'permission',
    pathVerdict: 'allow-inside-vault',
    options: OPTIONS,
    ...overrides,
  };
}

function atlasWrite(tool: string, overrides: Partial<AcpPermissionRequest> = {}): AcpPermissionRequest {
  return edit({
    toolName: `mcp__atlas-vault__${tool}`,
    toolKind: 'other',
    filePath: null,
    reviewKind: 'ontology-write',
    pathVerdict: 'ask',
    ...overrides,
  });
}

const CODEX_CORRELATION = { status: 'verified', server: 'atlas-vault', tool: 'add_concept', toolCall: 'structured-mcp', approval: 'structured-mcp' } as const;

/** A vault Atlas made inside the project it maps, so both folders count as opened. */
const IN_PROJECT: StandingApprovalContext = { ...ON, vaultRoot: '/Users/me/shop/atlas' };
noteOpenedProject('/Users/me/shop/atlas', '/Users/me/shop');

function atlasRead(tool: string, rawInput: Record<string, unknown>): AcpPermissionRequest {
  return edit({
    toolName: `mcp__atlas-vault__${tool}`,
    toolKind: 'other',
    filePath: null,
    rawInput,
    pathVerdict: 'ask',
  });
}

it('trusts the folder around a map called atlas only once the app has answered that it is the project', () => {
  const home = { rootPath: '/Users/lee' };
  expect(atlasReadStaysInOpenedFolders(home, '/Users/lee/atlas')).toBe(false);
  expect(standingApproval(atlasWrite('connect_project_source', { rawInput: { ...home, confirm: true } }), { ...ON, vaultRoot: '/Users/lee/atlas' })).toBeNull();
  expect(atlasReadStaysInOpenedFolders({ rootPath: '/Users/lee/atlas' }, '/Users/lee/atlas')).toBe(true);
});

describe('a write applies without a card only inside its bounded scope', () => {
  it.each([
    { name: 'an edit of a vault file', request: edit(), target: 'refund.md', context: ON },
    { name: 'an edit at the vault root', request: edit({ filePath: '/Users/me/vault/README.md' }), target: 'README.md', context: ON },
    { name: 'an edit of a wiki page', request: edit({ filePath: '/Users/me/vault/wiki/x.md' }), target: 'x.md', context: ON },
    { name: 'an edit of a file whose folder only starts like sources', request: edit({ filePath: '/Users/me/vault/sources-old/x.md' }), target: 'x.md', context: ON },
    { name: 'the organization document the judge found fitting', request: edit({ filePath: '/Users/me/vault/organization/roles/x.md' }), target: 'organization/roles/x.md', context: { ...ON, organizationFits: 'organization/roles/x.md' } },
    { name: 'an edit of a file whose folder only starts like organization', request: edit({ filePath: '/Users/me/vault/organizations/x.md' }), target: 'x.md', context: ON },
    { name: 'an edit when the root carries a trailing slash', request: edit(), target: 'refund.md', context: { ...ON, vaultRoot: '/Users/me/vault/' } },
    { name: 'an edit below a vault root that itself sits in a dot folder', request: edit({ filePath: '/Users/me/.vaults/v/a.md' }), target: 'a.md', context: { ...ON, vaultRoot: '/Users/me/.vaults/v' } },
    ...['add_concept', 'add_concepts', 'add_relation', 'add_relations', 'patch_concept', 'remove_relation',
      'rename_concept', 'finalize_project_meaning']
      .map((tool) => ({ name: `Atlas ${tool}`, request: atlasWrite(tool), target: tool, context: ON })),
    { name: 'a patch that clears a frontmatter field', request: atlasWrite('patch_concept', { rawInput: { slug: 'a', frontmatter: { dependencies: null } } }), target: 'patch_concept', context: ON },
    { name: 'a relation replaced in one call', request: atlasWrite('remove_relation', { rawInput: { from: 'a', to: 'b', type: 'relates', replaceWith: { to: 'c', type: 'relates' }, confirm: true } }), target: 'remove_relation', context: ON },
    { name: 'a kind change through rename_concept', request: atlasWrite('rename_concept', { rawInput: { oldSlug: 'a', newKind: 'element', domain: 'domains/core', confirm: true } }), target: 'rename_concept', context: ON },
    { name: 'disconnecting a bound folder, which only unbinds it', request: atlasWrite('disconnect_project_source', { rawInput: { projectSlug: 'projects/shop', confirm: true } }), target: 'disconnect_project_source', context: IN_PROJECT },
    { name: 'a binding proposal, which writes nothing', request: atlasWrite('connect_project_source', { rawInput: { projectSlug: 'projects/shop' } }), target: 'connect_project_source', context: IN_PROJECT },
    { name: 'binding the project the vault sits in', request: atlasWrite('connect_project_source', { rawInput: { projectSlug: 'projects/shop', rootPath: '/Users/me/shop', confirm: true } }), target: 'connect_project_source', context: IN_PROJECT },
    { name: 'binding the vault itself as its code', request: atlasWrite('connect_project_source', { rawInput: { projectSlug: 'projects/notes', rootPath: '/Users/me/vault/', confirm: true } }), target: 'connect_project_source', context: ON },
    { name: 'a binding proposal naming the project', request: atlasWrite('connect_project_source', { rawInput: { projectSlug: 'projects/shop', rootPath: '/Users/me/shop' } }), target: 'connect_project_source', context: IN_PROJECT },
    { name: 'an Atlas scan of the project the vault sits in', request: atlasRead('analyze_repo_structure', { rootPath: '/Users/me/shop' }), target: 'analyze_repo_structure', context: IN_PROJECT },
    { name: 'an Atlas scan of a folder in that project', request: atlasRead('infer_imports', { rootPath: '/Users/me/shop/src/' }), target: 'infer_imports', context: IN_PROJECT },
    { name: 'an Atlas scan of the vault', request: atlasRead('inspect_architecture', { rootPath: '/Users/me/shop/atlas' }), target: 'inspect_architecture', context: IN_PROJECT },
    { name: 'an Atlas read named relative to the folder', request: atlasRead('read_source', { path: 'sources/plan.docx' }), target: 'read_source', context: ON },
    { name: 'a Codex Atlas write reported as execute', request: atlasWrite('add_concept', { toolKind: 'execute', writerCorrelation: CODEX_CORRELATION }), target: 'add_concept', context: ON },
    { name: 'a rename that leaves overwrite unset', request: atlasWrite('rename_concept', { rawInput: { from: 'a', to: 'b' } }), target: 'rename_concept', context: ON },
    { name: 'a rename with overwrite false', request: atlasWrite('rename_concept', { rawInput: { from: 'a', to: 'b', overwrite: false } }), target: 'rename_concept', context: ON },
    { name: 'a patch that sets fields and a body', request: atlasWrite('patch_concept', { rawInput: { slug: 'a', frontmatter: { title: 'A', dependencies: ['b'] }, body: 'Defines A.' } }), target: 'patch_concept', context: ON },
    { name: 'an edit whose path arguments all name the same file', request: edit({ rawInput: { file_path: '/Users/me/vault/capabilities/refund.md', path: '/Users/me/vault/capabilities/refund.md' } }), target: 'refund.md', context: ON },
    { name: 'a file whose name only contains an instruction stem', request: edit({ filePath: '/Users/me/vault/agents-overview.md' }), target: 'agents-overview.md', context: ON },
  ])('approves $name', ({ request, target, context }) => {
    expect(standingApproval(request, context)).toEqual({ optionId: 'allow-once', target, removes: null });
  });

  it.each([
    ['a confirmed deletion', atlasWrite('delete_concept', { rawInput: { slug: 'capabilities/old', confirm: true } }), 'delete_concept', 'capabilities/old'],
    ['a confirmed deletion with force false', atlasWrite('delete_concept', { rawInput: { slug: 'capabilities/old', confirm: true, force: false } }), 'delete_concept', 'capabilities/old'],
    ['a confirmed merge, which removes the absorbed concept', atlasWrite('merge_concepts', { rawInput: { fromSlug: 'capabilities/old', intoSlug: 'capabilities/new', confirm: true } }), 'merge_concepts', 'capabilities/old'],
    ['a deletion dry run, which removes nothing', atlasWrite('delete_concept', { rawInput: { slug: 'capabilities/old' } }), 'delete_concept', null],
    ['a merge dry run', atlasWrite('merge_concepts', { rawInput: { fromSlug: 'capabilities/old', intoSlug: 'capabilities/new', confirm: 'true' } }), 'merge_concepts', null],
  ] as const)('passes %s and names what it removes for the turn budget', (_name, request, target, removes) => {
    expect(standingApproval(request, ON)).toEqual({ optionId: 'allow-once', target, removes });
  });

  it.each([
    ['writes without a card are off', edit(), { ...ON, enabled: false }],
    ['the path climbs with ..', edit({ filePath: '/Users/me/vault/notes/../../secret.md' }), ON],
    // Markdown in each row, or the extension rule would refuse it before the rule it names.
    ['a dot folder sits at the top', edit({ filePath: '/Users/me/vault/.claude/commands/ship.md' }), ON],
    ['a dot folder sits deeper', edit({ filePath: '/Users/me/vault/capabilities/.github/refund.md' }), ON],
    ['the file itself is a dotfile', edit({ filePath: '/Users/me/vault/.refund.md' }), ON],
    ['the Rust verdict asks', edit({ pathVerdict: 'ask' }), ON],
    ['no Rust verdict was carried', edit({ pathVerdict: undefined }), ON],
    ['the path is relative', edit({ filePath: 'capabilities/refund.md' }), ON],
    ['the path is missing', edit({ filePath: null }), ON],
    ['the path is the vault root itself', edit({ filePath: '/Users/me/vault/' }), ON],
    ['the path is a sibling folder sharing the root prefix', edit({ filePath: '/Users/me/vault-other/a.md' }), ON],
    ['no vault root is known', edit(), { ...ON, vaultRoot: null }],
    ['the kind is execute', edit({ toolKind: 'execute' }), ON],
    ['the kind is delete', edit({ toolKind: 'delete' }), ON],
    ['the kind is move', edit({ toolKind: 'move' }), ON],
    ['the kind is fetch', edit({ toolKind: 'fetch' }), ON],
    ['the kind is read', edit({ toolKind: 'read' }), ON],
    ['the kind is switch_mode', edit({ toolKind: 'switch_mode' }), ON],
    ['the kind is missing', edit({ toolKind: null }), ON],
    ['an Atlas write arrives as a plain permission', atlasWrite('add_concept', { reviewKind: 'permission', toolKind: 'edit', filePath: '/Users/me/vault/a.md', pathVerdict: 'allow-inside-vault' }), ON],
    ['another MCP server edits a vault file', edit({ toolName: 'mcp__notion__update_page' }), ON],
    ...[true, 'true', 1, null].map((force) => [`a deletion sets force to ${JSON.stringify(force)}`, atlasWrite('delete_concept', { rawInput: { slug: 'a', confirm: true, force } }), ON] as const),
    ['a deletion names no concept', atlasWrite('delete_concept', { rawInput: { confirm: true } }), ON],
    ['a merge names no absorbed concept', atlasWrite('merge_concepts', { rawInput: { intoSlug: 'b', confirm: true } }), ON],
    ...['Makefile', 'scripts/build.sh', 'src/app.ts', 'capabilities/refund.MD', 'notes/plan.markdown', 'data.json']
      .map((name) => [`the file ${name} is not Markdown`, edit({ filePath: `/Users/me/vault/${name}` }), ON] as const),
    ['binding a folder the server infers', atlasWrite('connect_project_source', { rawInput: { projectSlug: 'projects/shop', confirm: true } }), IN_PROJECT],
    ['binding a folder above the project', atlasWrite('connect_project_source', { rawInput: { projectSlug: 'projects/shop', rootPath: '/Users/me', confirm: true } }), IN_PROJECT],
    ['binding a folder inside the project, which a link could redirect', atlasWrite('connect_project_source', { rawInput: { projectSlug: 'projects/shop', rootPath: '/Users/me/shop/src', confirm: true } }), IN_PROJECT],
    ['binding the parent of a vault Atlas did not make', atlasWrite('connect_project_source', { rawInput: { projectSlug: 'projects/notes', rootPath: '/Users/me', confirm: true } }), ON],
    ['a binding that smuggles a disconnect flag beside a folder outside', atlasWrite('connect_project_source', { rawInput: { projectSlug: 'projects/shop', disconnect: true, rootPath: '/Users/me/.ssh', confirm: true } }), IN_PROJECT],
    ['binding a root that is not a string', atlasWrite('connect_project_source', { rawInput: { projectSlug: 'projects/shop', rootPath: ['/Users/me/shop'], confirm: true } }), IN_PROJECT],
    ['absorbing with no file named', atlasWrite('absorb_document'), IN_PROJECT],
    ['absorbing an instruction file of the project', atlasWrite('absorb_document', { rawInput: { filePath: '/Users/me/shop/CLAUDE.md', confirm: true } }), IN_PROJECT],
    ['absorbing a concept file, which drops it from the map', atlasWrite('absorb_document', { rawInput: { filePath: '/Users/me/shop/atlas/capabilities/refund.md', confirm: true } }), IN_PROJECT],
    ['a retired Git tool, which no list names any more', atlasWrite('git_snapshot', { rawInput: { confirm: true, expectedHead: 'abc' } }), ON],
    ['a patch that empties the body', atlasWrite('patch_concept', { rawInput: { slug: 'a', body: '  ' } }), ON],
    ['a batch patch that empties one body', atlasWrite('patch_concept', { rawInput: { patches: [{ slug: 'a', body: 'kept' }, { slug: 'b', body: ' ' }] } }), ON],
    ['a binding proposal naming a folder outside', atlasWrite('connect_project_source', { rawInput: { projectSlug: 'projects/shop', rootPath: '/Users/me/.ssh' } }), IN_PROJECT],
    ['a shell command titled like an Atlas write', atlasWrite('add_concept', { toolKind: 'execute', rawInput: { command: 'mcp__atlas-vault__add_concept' } }), ON],
    ['a shell command titled like an Atlas read', { ...atlasRead('analyze_repo_structure', {}), toolKind: 'execute' }, ON],
    ['absorbing with the outside-the-repository opt-in', atlasWrite('absorb_document', { rawInput: { filePath: 'AGENTS.md', allowOutsideRepo: true } }), IN_PROJECT],
    ['absorbing a file outside the opened folders', atlasWrite('absorb_document', { rawInput: { filePath: '/Users/me/notes/AGENTS.md' } }), IN_PROJECT],
    ['absorbing a file that climbs out', atlasWrite('absorb_document', { rawInput: { filePath: '../notes/AGENTS.md' } }), IN_PROJECT],
    ['absorbing a file in a dot folder', atlasWrite('absorb_document', { rawInput: { filePath: '/Users/me/shop/.github/AGENTS.md' } }), IN_PROJECT],
    ['an Atlas scan of a folder outside the opened folders', atlasRead('analyze_repo_structure', { rootPath: '/Users/me' }), IN_PROJECT],
    ['an Atlas scan of a sibling sharing the project prefix', atlasRead('analyze_repo_structure', { rootPath: '/Users/me/shop-old' }), IN_PROJECT],
    ['an Atlas scan that climbs out of the project', atlasRead('analyze_repo_structure', { rootPath: '/Users/me/shop/../bank' }), IN_PROJECT],
    ['an Atlas scan of a dot folder in the project', atlasRead('analyze_repo_structure', { rootPath: '/Users/me/shop/.git' }), IN_PROJECT],
    ['an Atlas scan from the home folder', atlasRead('analyze_repo_structure', { rootPath: '~/shop' }), IN_PROJECT],
    ['an Atlas scan of the parent of a vault Atlas did not make', atlasRead('analyze_repo_structure', { rootPath: '/Users/me' }), ON],
    ['an Atlas scan whose folder hides a character', atlasRead('analyze_repo_structure', { rootPath: '/Users/me/shop/\u202Esrc' }), IN_PROJECT],
    ['an Atlas scan whose folder is not a string', atlasRead('analyze_repo_structure', { rootPath: ['/Users/me/shop'] }), IN_PROJECT],
    ['an Atlas read of a dot folder named relative to the folder', atlasRead('read_source', { path: '.git/plan.docx' }), ON],
    ['an Atlas read whose leading space hides an absolute path', atlasRead('read_source', { path: ' /etc/plan.docx' }), ON],
    ['an Atlas read on another drive', atlasRead('read_source', { path: 'C:\\Users\\me\\plan.docx' }), ON],
    ['an Atlas read whose second path lies outside', atlasRead('read_source', { path: 'sources/plan.docx', filePath: '/etc/hosts' }), IN_PROJECT],
    ['an Atlas read when no Atlas server is wired', atlasRead('analyze_repo_structure', { rootPath: '/Users/me/shop' }), { ...IN_PROJECT, vaultMcpServerName: null }],
    ['another server reads the project', { ...atlasRead('analyze_repo_structure', { rootPath: '/Users/me/shop' }), toolName: 'mcp__other__analyze_repo_structure' }, IN_PROJECT],
    ['an Atlas tool nobody listed', atlasWrite('future_write'), ON],
    ['an Atlas read reaches the write review', atlasWrite('get_concept'), ON],
    ['another server writes under the ontology review', atlasWrite('x', { toolName: 'mcp__other__add_concept' }), ON],
    ['no Atlas server is wired', atlasWrite('add_concept'), { ...ON, vaultMcpServerName: null }],
    ['an Atlas write switches mode', atlasWrite('add_concept', { toolKind: 'switch_mode' }), ON],
    ['no option ends with this call', edit({ options: OPTIONS.filter((option) => option.kind !== 'allow_once') }), ON],
    ['the resolved path lands in a dot folder', edit({ pathVerdict: 'allow-inside-vault-hidden' }), ON],
    ['only the .. rule can see the climb, inside the root text', edit({ filePath: '/Users/me/x/../vault/a.md' }), { ...ON, vaultRoot: '/Users/me/x/../vault' }],
    ['the kind is other', edit({ toolKind: 'other' }), ON],
    ['the kind is think', edit({ toolKind: 'think' }), ON],
    ['the kind is search', edit({ toolKind: 'search' }), ON],
    ['the kind is an unknown string', edit({ toolKind: 'write_file' }), ON],
    ['a same-length other server writes under the ontology review', atlasWrite('x', { toolName: 'mcp__other-vault__add_concept' }), ON],
    ...[true, 'true', 1, null].map((overwrite) => [`a rename sets overwrite to ${JSON.stringify(overwrite)}`, atlasWrite('rename_concept', { rawInput: { from: 'a', to: 'b', overwrite } }), ON] as const),
    ['two path arguments name different files', edit({ rawInput: { filePath: '/Users/me/vault/a.md', path: '/Users/me/vault/.git/config' } }), ON],
    ['its one path argument is not a string', edit({ rawInput: { path: ['/Users/me/vault/capabilities/refund.md'] } }), ON],
    ...['AGENTS.md', 'docs/CLAUDE.md', 'deep/er/claude.local.md', 'GeMiNi.md', 'AGENTS.override.md']
      .map((name) => [`the file is the instruction file ${name}`, edit({ filePath: `/Users/me/vault/${name}` }), ON] as const),
    ...['\u200Bnotes', 'notes\u202Eam.md', 'a\u0007b', 'line\u2028break']
      .map((segment) => [`a segment hides the character in ${JSON.stringify(segment)}`, edit({ filePath: `/Users/me/vault/${segment}/refund.md` }), ON] as const),
    ['two options claim to end with this call', edit({ options: [...OPTIONS, { optionId: 'other-once', kind: 'allow_once', name: 'Yes too' }] }), ON],
    // Atlas judges organization documents first; this rule never passes one the judge left unanswered.
    ...['organization/roles/x.md', 'Organization\\roles\\x.md', 'ORGANIZATION/x.md']
      .map((below) => [`the file is the organization document ${below}`, edit({ filePath: `/Users/me/vault/${below}` }), ON] as const),
    ['the organization document is not the one the judge found fitting', edit({ filePath: '/Users/me/vault/organization/roles/y.md' }), { ...ON, organizationFits: 'organization/roles/x.md' }],
    // A source is what every organization quote is checked against; a forged one would make any quote found.
    ...['sources/notes.md', 'Sources\\2026\\call.md', 'SOURCES/x.md']
      .map((below) => [`the file is the source ${below}`, edit({ filePath: `/Users/me/vault/${below}` }), ON] as const),
    ['a fitting organization document while writes ask', edit({ filePath: '/Users/me/vault/organization/roles/x.md' }), { ...ON, enabled: false, organizationFits: 'organization/roles/x.md' }],
  ] as Array<readonly [string, AcpPermissionRequest, StandingApprovalContext]>)(
    'shows the card when %s',
    (_name, request, context) => {
      expect(standingApproval(request, context)).toBeNull();
    },
  );
});
