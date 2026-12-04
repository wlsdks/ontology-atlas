import { describe, expect, it } from 'vitest';

import { deliverableWriteScope, OUTSIDE_DELIVERABLES } from './deliverable-write-scope';

const ROOT = '/Users/me/acme';
const write = (filePath: string, toolKind: string | null = 'edit') => deliverableWriteScope({ filePath, toolKind }, ROOT);

describe('deliverableWriteScope', () => {
  it('lets a file directly under deliverables/ through to the judge, and a read anywhere', () => {
    expect(write(`${ROOT}/deliverables/2026-12-04-scope.md`)).toBeNull();
    expect(write(`${ROOT}/organization/roles/lead.md`, 'read')).toBeNull();
  });

  it('refuses a write anywhere else in the folder, organization documents included', () => {
    for (const path of [`${ROOT}/organization/roles/lead.md`, `${ROOT}/sources/notes.md`, `${ROOT}/deliverables/2026/x.md`, `${ROOT}/deliverables/../x.md`]) {
      expect(write(path)).toEqual({ reject: OUTSIDE_DELIVERABLES });
    }
  });

  it('leaves a write outside the folder to the app', () => {
    expect(write('/elsewhere/deliverables/x.md')).toBeNull();
  });
});
