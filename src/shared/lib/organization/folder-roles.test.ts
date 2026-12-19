import { describe, expect, it } from 'vitest';

import { folderRoles } from './folder-roles';

const role = (slug: string, title: string, type: unknown = 'role') => ({ slug, title, frontmatter: { type } });

describe('the roles a value can have been told by', () => {
  it('are the role documents of the roles folder, by title', () => {
    expect(folderRoles([
      role('organization/roles/finance-lead', 'Finance lead'),
      role('organization/roles/claims-team-lead', 'Claims team lead'),
    ], 'en')).toEqual([
      { slug: 'organization/roles/claims-team-lead', title: 'Claims team lead' },
      { slug: 'organization/roles/finance-lead', title: 'Finance lead' },
    ]);
  });

  it('leave out the template, another type, another folder and a nested file', () => {
    expect(folderRoles([
      role('organization/roles/_template', 'Template'),
      role('organization/roles/lead', 'Lead', 'unit'),
      role('organization/units/lead', 'Lead'),
      role('organization/roles/team/lead', 'Lead'),
      role('organization/roles/lead', 'Lead'),
    ], 'en').map((entry) => entry.slug)).toEqual(['organization/roles/lead']);
  });
});
