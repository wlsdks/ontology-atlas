import { describe, expect, it, vi } from 'vitest';

import { OUTSIDE_ORGANIZATION, organizationWriteDecision, type OrganizationWriteReads } from './organization-write-decision';

const ROOT = '/Users/me/acme';
const PATH = 'organization/roles/lead.md';

function reads(partial: Partial<OrganizationWriteReads> = {}): OrganizationWriteReads {
  return { text: vi.fn(async () => 'before'), judge: vi.fn(async () => []), ...partial };
}

describe('organizationWriteDecision', () => {
  it('allows a write the crate finds nothing in, naming the path', async () => {
    const folder = reads();
    expect(await organizationWriteDecision({ filePath: `${ROOT}/${PATH}`, rawInput: { content: 'whole' }, toolKind: 'edit' }, ROOT, folder)).toBe(PATH);
    expect(folder.judge).toHaveBeenCalledWith(ROOT, PATH, 'whole');
  });

  it('judges an edit on the file as it is on disk', async () => {
    const folder = reads({ text: vi.fn(async () => 'title: Lead\n') });
    await organizationWriteDecision({ filePath: `${ROOT}/${PATH}`, rawInput: { old_string: 'Lead', new_string: 'Claims lead' }, toolKind: 'edit' }, ROOT, folder);
    expect(folder.judge).toHaveBeenCalledWith(ROOT, PATH, 'title: Claims lead\n');
  });

  it('refuses a write with problems, one sentence each', async () => {
    const folder = reads({ judge: vi.fn(async () => [
      { where: 'organization/roles/lead claim 2', code: 'quote-not-in-source', detail: 'I lead claims' },
      { where: 'organization/roles/lead', code: 'missing-field:summary', detail: '' },
    ]) });
    const decision = await organizationWriteDecision({ filePath: `${ROOT}/${PATH}`, rawInput: { content: 'x' }, toolKind: 'edit' }, ROOT, folder);
    expect(decision).toEqual({ reject: 'organization/roles/lead claim 2: the quote is not in its source word for word ("I lead claims"); copy it exactly from the file.\norganization/roles/lead: add the summary key.' });
  });

  it('refuses a write elsewhere in the folder and leaves one outside it to the app', async () => {
    expect(await organizationWriteDecision({ filePath: `${ROOT}/sources/notes.md`, rawInput: { content: 'x' }, toolKind: 'edit' }, ROOT, reads())).toEqual({ reject: OUTSIDE_ORGANIZATION });
    expect(await organizationWriteDecision({ filePath: '/tmp/elsewhere.md', rawInput: { content: 'x' }, toolKind: 'edit' }, ROOT, reads())).toBeNull();
    expect(await organizationWriteDecision({ filePath: `${ROOT}/sources/notes.md`, rawInput: {}, toolKind: 'read' }, ROOT, reads())).toBeNull();
  });

  it('asks when the judge cannot be reached or the text cannot be known', async () => {
    const request = { filePath: `${ROOT}/${PATH}`, rawInput: { content: 'x' }, toolKind: 'edit' };
    expect(await organizationWriteDecision(request, ROOT, reads({ judge: vi.fn(async () => { throw new Error('gone'); }) }))).toEqual({ ask: true });
    expect(await organizationWriteDecision(request, ROOT, reads({ judge: vi.fn(async () => null) }))).toEqual({ ask: true });
    expect(await organizationWriteDecision({ ...request, rawInput: { old_string: 'absent', new_string: 'y' } }, ROOT, reads())).toEqual({ ask: true });
  });
});
