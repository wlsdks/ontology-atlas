import { describe, expect, it, vi } from 'vitest';

import { organizationPathOf, organizationWriteDecision, type OrganizationWriteJudge } from './organization-write-judge';
import type { AcpPermissionRequest } from './permission-request';

const ROOT = '/Users/me/acme';
const PATH = 'organization/roles/lead.md';

function judge(partial: Partial<OrganizationWriteJudge> = {}): OrganizationWriteJudge {
  return { text: vi.fn(async () => 'before'), judge: vi.fn(async () => []), ...partial };
}

function request(filePath: string | null, rawInput: Record<string, unknown>, toolKind = 'edit'): AcpPermissionRequest {
  return { title: 'Write', toolCallId: 'c', toolName: 'Write', toolKind, filePath, rawInput, reviewKind: 'permission', options: [] } as AcpPermissionRequest;
}

describe('organizationPathOf', () => {
  it.each([
    [`${ROOT}/${PATH}`, ROOT, PATH],
    [`${ROOT}/Organization/roles/lead.md`, `${ROOT}/`, 'Organization/roles/lead.md'],
    ['C:\\acme\\organization\\roles\\lead.md', 'C:\\acme', PATH],
    ['C:\\acme/organization/roles/lead.md', 'C:\\acme\\', PATH],
    [`${ROOT}/wiki/../organization/x.md`, ROOT, 'organization/x.md'],
    ['organization/x.md', ROOT, 'organization/x.md'],
    [`${ROOT}/organization`, ROOT, 'organization'],
  ])('%s under %s is %s', (path, root, expected) => {
    expect(organizationPathOf(path, root)).toBe(expected);
  });

  it.each([
    [`${ROOT}/wiki/organization.md`, ROOT],
    [`${ROOT}/organizations/x.md`, ROOT],
    ['/elsewhere/organization/x.md', ROOT],
    [`${ROOT}/organization/../wiki/x.md`, ROOT],
    ['../organization/x.md', ROOT],
  ])('%s under %s is not', (path, root) => {
    expect(organizationPathOf(path, root)).toBeNull();
  });
});

describe('organizationWriteDecision', () => {
  it('says a write the crate finds nothing in fits, and only that', async () => {
    expect(await organizationWriteDecision(request(`${ROOT}/${PATH}`, { content: 'x' }), ROOT, judge())).toEqual({ fits: PATH });
  });

  it('judges an edit on the file as it is on disk', async () => {
    const reads = judge({ text: vi.fn(async () => 'title: Lead\n') });
    await organizationWriteDecision(request(`${ROOT}/${PATH}`, { old_string: 'Lead', new_string: 'Claims lead' }), ROOT, reads);
    expect(reads.judge).toHaveBeenCalledWith(ROOT, PATH, 'title: Claims lead\n');
  });

  it('refuses a write with problems, one sentence each', async () => {
    const reads = judge({ judge: vi.fn(async () => [
      { where: 'organization/roles/lead claim 2', code: 'quote-not-in-source', detail: 'I lead claims' },
      { where: 'organization/roles/lead', code: 'missing-field:summary', detail: '' },
    ]) });
    expect(await organizationWriteDecision(request(`${ROOT}/${PATH}`, { content: 'x' }), ROOT, reads)).toEqual({
      reject: 'organization/roles/lead claim 2: the quote is not in its source word for word ("I lead claims"); copy it exactly from the file.\norganization/roles/lead: add the summary key.',
    });
  });

  it('is not the judge of a path outside the folder or of a read', async () => {
    expect(await organizationWriteDecision(request(`${ROOT}/sources/notes.md`, { content: 'x' }), ROOT, judge())).toBeNull();
    expect(await organizationWriteDecision(request(`${ROOT}/${PATH}`, {}, 'read'), ROOT, judge())).toBeNull();
  });

  it('asks for a delete, a move, two documents at once, unknown text, and a judge that is absent or fails', async () => {
    const write = request(`${ROOT}/${PATH}`, { content: 'x' });
    expect(await organizationWriteDecision(request(`${ROOT}/${PATH}`, {}, 'delete'), ROOT, judge())).toEqual({ ask: true });
    expect(await organizationWriteDecision(request(`${ROOT}/wiki/a.md`, { targetPath: `${ROOT}/organization/a.md` }, 'move'), ROOT, judge())).toEqual({ ask: true });
    expect(await organizationWriteDecision(request(`${ROOT}/${PATH}`, { content: 'x', path: `${ROOT}/organization/other.md` }), ROOT, judge())).toEqual({ ask: true });
    expect(await organizationWriteDecision(request(`${ROOT}/${PATH}`, { old_string: 'absent', new_string: 'y' }), ROOT, judge())).toEqual({ ask: true });
    expect(await organizationWriteDecision(write, ROOT, null)).toEqual({ ask: true });
    expect(await organizationWriteDecision(write, ROOT, judge({ judge: vi.fn(async () => null) }))).toEqual({ ask: true });
    expect(await organizationWriteDecision(write, ROOT, judge({ judge: vi.fn(async () => { throw new Error('gone'); }) }))).toEqual({ ask: true });
  });
});
