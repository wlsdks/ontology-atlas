import { describe, expect, it } from 'vitest';

import { offersOrganization } from './use-organization-offer';

describe('the first card asks whether a folder is an organization only when it is nothing yet', () => {
  it('asks in a folder of plain notes, and in an empty one', () => {
    expect(offersOrganization([{ slug: '2026-11-09-kickoff' }, { slug: 'notes/standup', frontmatter: { title: 'Standup' } }])).toBe(true);
    expect(offersOrganization([])).toBe(true);
  });

  it('never asks in a folder with a map document, a wiki, or an organization', () => {
    expect(offersOrganization([{ slug: 'kickoff' }, { slug: 'project', frontmatter: { kind: 'project' } }])).toBe(false);
    expect(offersOrganization([{ slug: 'kickoff' }, { slug: 'wiki/_template' }])).toBe(false);
    expect(offersOrganization([{ slug: 'kickoff' }, { slug: 'organization/_template' }])).toBe(false);
  });
});
