import { describe, expect, it } from 'vitest';

import { deliverableWriteScope } from './deliverable-write-scope';

const ROOT = '/Users/me/acme';
const refused = (reject: string) => ({ reject, because: { only: 'deliverables' } });
const write = (filePath: string, toolKind: string | null = 'edit') => deliverableWriteScope({ filePath, toolKind }, ROOT);

describe('deliverableWriteScope', () => {
  it('lets a name the screen makes through to the judge, and a read anywhere', () => {
    for (const name of ['2026-12-04-scope.md', '2026-12-04-weekly.md', '2026-12-04-field-note-2.md', '2026-12-04-scope-12.md']) {
      expect(write(`${ROOT}/deliverables/${name}`)).toBeNull();
    }
    expect(write(`${ROOT}/organization/roles/lead.md`, 'read')).toBeNull();
  });

  it('refuses a write anywhere else in the folder, organization documents included', () => {
    for (const path of ['organization/roles/lead.md', 'sources/notes.md', 'deliverables/2026/x.md', 'deliverables/../x.md']) {
      expect(write(`${ROOT}/${path}`)).toEqual(refused(path));
    }
  });

  it('refuses any other file directly under deliverables/, which the crate would not judge or the screen not list', () => {
    for (const name of ['_template.md', 'notes.txt', 'x.MD', 'x.md', '2026-12-04-monthly.md', '2026-12-04-scope-1.md', '2026-12-04-scope.MD', '.2026-12-04-scope.md']) {
      expect(write(`${ROOT}/deliverables/${name}`)).toEqual(refused(`deliverables/${name}`));
    }
  });

  it('lets a shape fix rewrite its own file under a name the screen did not make, and no other', () => {
    expect(write(`${ROOT}/deliverables/call-notes.md`)).toEqual(refused('deliverables/call-notes.md'));
    const fixing = (filePath: string) => deliverableWriteScope({ filePath, toolKind: 'edit' }, ROOT, 'deliverables/call-notes.md');
    expect(fixing(`${ROOT}/deliverables/call-notes.md`)).toBeNull();
    expect(fixing(`${ROOT}/deliverables/other.md`)).toEqual(refused('deliverables/other.md'));
    expect(deliverableWriteScope({ filePath: `${ROOT}/deliverables/_template.md`, toolKind: 'edit' }, ROOT, 'deliverables/_template.md')).toEqual(refused('deliverables/_template.md'));
  });

  it('refuses a write in the folder with no file named, as before', () => {
    expect(write(`${ROOT}/deliverables`)).toEqual(refused('deliverables'));
  });

  it('leaves a write outside the folder to the app', () => {
    expect(write('/elsewhere/deliverables/x.md')).toBeNull();
  });
});
