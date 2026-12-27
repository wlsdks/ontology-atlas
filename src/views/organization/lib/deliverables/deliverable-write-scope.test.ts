import { describe, expect, it } from 'vitest';

import { isOutsideDeliverables } from './deliverable-write-scope';

const ROOT = '/Users/me/acme';
const write = (filePath: string, toolKind: string | null = 'edit') => isOutsideDeliverables({ filePath, toolKind }, ROOT);

describe('isOutsideDeliverables', () => {
  it('is no name the screen makes, and no read anywhere', () => {
    for (const name of ['2026-12-04-scope.md', '2026-12-04-weekly.md', '2026-12-04-field-note-2.md', '2026-12-04-scope-12.md']) {
      expect(write(`${ROOT}/deliverables/${name}`)).toBe(false);
    }
    expect(write(`${ROOT}/organization/roles/lead.md`, 'read')).toBe(false);
  });

  it('is a write anywhere else in the folder, organization documents included', () => {
    for (const path of ['organization/roles/lead.md', 'sources/notes.md', 'deliverables/2026/x.md', 'deliverables/../x.md']) {
      expect(write(`${ROOT}/${path}`)).toBe(true);
    }
  });

  it('is any other file directly under deliverables/, which the crate would not judge or the screen not list', () => {
    for (const name of ['_template.md', 'notes.txt', 'x.MD', 'x.md', '2026-12-04-monthly.md', '2026-12-04-scope-1.md', '2026-12-04-scope.MD', '.2026-12-04-scope.md']) {
      expect(write(`${ROOT}/deliverables/${name}`)).toBe(true);
    }
  });

  it('lets a shape fix rewrite its own file under a name the screen did not make, and no other', () => {
    expect(write(`${ROOT}/deliverables/call-notes.md`)).toBe(true);
    const fixing = (filePath: string) => isOutsideDeliverables({ filePath, toolKind: 'edit' }, ROOT, 'deliverables/call-notes.md');
    expect(fixing(`${ROOT}/deliverables/call-notes.md`)).toBe(false);
    expect(fixing(`${ROOT}/deliverables/other.md`)).toBe(true);
    expect(isOutsideDeliverables({ filePath: `${ROOT}/deliverables/_template.md`, toolKind: 'edit' }, ROOT, 'deliverables/_template.md')).toBe(true);
  });

  it('is a write in the folder with no file named', () => {
    expect(write(`${ROOT}/deliverables`)).toBe(true);
  });

  it('is no write outside the folder', () => {
    expect(write('/elsewhere/deliverables/x.md')).toBe(false);
  });
});
