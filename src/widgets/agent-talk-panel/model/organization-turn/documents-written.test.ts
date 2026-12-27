import { describe, expect, it } from 'vitest';

import type { TalkEvent } from '@/features/agent-talk';

import { organizationDocumentSlug, organizationDocumentWritten } from './documents-written';

const ROOT = '/Users/me/acme';
const tool = (rawInput: unknown, status = 'completed', toolKind = 'edit'): Extract<TalkEvent, { kind: 'tool' }> => ({ kind: 'tool', id: 'w', title: 'Write', toolKind, status, rawInput });

describe('organizationDocumentWritten', () => {
  it('names the document a completed write put under organization/', () => {
    expect(organizationDocumentWritten(tool({ file_path: `${ROOT}/organization/units/claims-team.md` }), ROOT)).toBe('organization/units/claims-team');
  });

  it('names nothing for a write still running or failed, a read, a source, or the folder\'s own files', () => {
    const units = { file_path: `${ROOT}/organization/units/claims-team.md` };
    expect(organizationDocumentWritten(tool(units, 'in_progress'), ROOT)).toBeNull();
    expect(organizationDocumentWritten(tool(units, 'failed'), ROOT)).toBeNull();
    expect(organizationDocumentWritten(tool(units, 'completed', 'read'), ROOT)).toBeNull();
    expect(organizationDocumentWritten(tool({ file_path: `${ROOT}/sources/notes.md` }), ROOT)).toBeNull();
    expect(organizationDocumentWritten(tool({ file_path: `${ROOT}/organization/_log.md` }), ROOT)).toBeNull();
    expect(organizationDocumentWritten(tool({ file_path: `${ROOT}/organization/units/chart.png` }), ROOT)).toBeNull();
  });
});

describe('organizationDocumentSlug', () => {
  it('reads a path relative to the folder as one inside it, and one outside the folder as none', () => {
    expect(organizationDocumentSlug('organization/roles/lead.md', ROOT)).toBe('organization/roles/lead');
    expect(organizationDocumentSlug('/elsewhere/organization/roles/lead.md', ROOT)).toBeNull();
    expect(organizationDocumentSlug(null, ROOT)).toBeNull();
  });
});
