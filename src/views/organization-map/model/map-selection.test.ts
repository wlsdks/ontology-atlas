import { describe, expect, it } from 'vitest';

import { shownSelection } from './map-selection';

const drawn = new Map([['organization/roles/lead', {}]]);

describe('the selection the organization map shows', () => {
  it('keeps a selection while its document is drawn in the same folder', () => {
    expect(shownSelection({ rootPath: '/folder', slug: 'organization/roles/lead' }, '/folder', drawn)?.slug).toBe('organization/roles/lead');
  });

  it('shows nothing once a re-read removed the selected document, or in another folder', () => {
    expect(shownSelection({ rootPath: '/folder', slug: 'organization/roles/gone' }, '/folder', drawn)).toBeNull();
    expect(shownSelection({ rootPath: '/other', slug: 'organization/roles/lead' }, '/folder', drawn)).toBeNull();
  });
});
