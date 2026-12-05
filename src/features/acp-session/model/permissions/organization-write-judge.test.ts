import { describe, expect, it, vi } from 'vitest';

import { organizationPathOf, organizationWriteDecision, problemAdvice, type OrganizationWriteJudge } from './organization-write-judge';
import type { AcpPermissionRequest } from './permission-request';

const ROOT = '/Users/me/acme';
const PATH = 'organization/roles/lead.md';

function judge(partial: Partial<OrganizationWriteJudge> = {}): OrganizationWriteJudge {
  return { text: vi.fn(async () => 'before'), judge: vi.fn(async () => ({ refused: [], setAside: [] })), ...partial };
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

  it('refuses only what the crate refuses, one sentence each', async () => {
    const reads = judge({ judge: vi.fn(async () => ({
      refused: [
        { where: 'organization/roles/lead claim 2', code: 'ruling-changed', detail: '' },
        { where: 'organization/roles/lead', code: 'current-unreadable', detail: 'bad yaml' },
      ],
      setAside: [{ where: 'organization/roles/lead claim 1', code: 'quote-not-in-source', detail: 'I lead claims' }],
    })) });
    expect(await organizationWriteDecision(request(`${ROOT}/${PATH}`, { content: 'x' }), ROOT, reads)).toEqual({
      reject: 'organization/roles/lead claim 2: do not add or remove ruled_out; only a person does.\n'
        + "organization/roles/lead: the file on disk cannot be read as an organization document, so Atlas cannot tell whether a ruling or the person's reading would be lost; ask the person.",
    });
  });

  it.each([
    'measure-not-on-goal', 'measure-value', 'measure-without-name', 'measure-too-long', 'measure-value-not-a-number',
    'unit-not-on-measure', 'sample-not-on-reading', 'judged-not-on-target', 'bad-sample', 'bad-date:judged',
  ])('tells the agent what to write instead for the measure code %s', (code) => {
    expect(problemAdvice({ code: 'an-unknown-code', detail: 'x' })).toBe('an-unknown-code (x).');
    expect(problemAdvice({ code, detail: 'x' })).not.toBe(`${code} (x).`);
  });

  it('lets a write whose problems are all set aside through as fitting: shape is judged when the folder is read', async () => {
    const reads = judge({ judge: vi.fn(async () => ({
      refused: [],
      setAside: [
        { where: 'organization/roles/lead claim 1', code: 'target-missing', detail: 'organization/units/claims' },
        { where: 'organization/roles/lead claim 2', code: 'quote-not-in-source', detail: 'I lead claims' },
      ],
    })) });
    expect(await organizationWriteDecision(request(`${ROOT}/${PATH}`, { content: 'x' }), ROOT, reads)).toEqual({ fits: PATH });
  });

  it('sends a deliverable to the crate and refuses a change under ## Mine with its own advice', async () => {
    const DELIVERABLE = 'deliverables/2026-12-04-weekly.md';
    const reads = judge({ judge: vi.fn(async () => ({ refused: [{ where: DELIVERABLE, code: 'mine-changed', detail: 'an agent never writes under ## Mine' }], setAside: [] })) });
    expect(await organizationWriteDecision(request(`${ROOT}/${DELIVERABLE}`, { content: 'x' }), ROOT, reads)).toEqual({
      reject: `${DELIVERABLE}: do not write under ## Mine; it belongs to the person. Leave it exactly as it is on disk.`,
    });
    expect(reads.judge).toHaveBeenCalledWith(ROOT, DELIVERABLE, 'x');
  });

  it('leaves every other file of a deliverables folder out of the judge, as the crate reads no deliverable there', async () => {
    for (const path of ['deliverables/_template.md', 'deliverables/2026/weekly.md', 'deliverables/notes.txt', 'deliverables/.md']) {
      expect(await organizationWriteDecision(request(`${ROOT}/${path}`, { content: 'x' }), ROOT, judge())).toBeNull();
    }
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
    expect(await organizationWriteDecision(write, ROOT, judge({ judge: vi.fn(async () => [] as never) }))).toEqual({ ask: true });
    expect(await organizationWriteDecision(write, ROOT, judge({ judge: vi.fn(async () => { throw new Error('gone'); }) }))).toEqual({ ask: true });
  });
});
