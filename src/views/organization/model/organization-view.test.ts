import { describe, expect, it } from 'vitest';

import { organizationSearch } from '@/shared/lib/navigation/screen-searches';

import { document, overview } from './organization-overview.fixture';
import { addressOfView, landingView, viewOfAddress } from './organization-view';

describe('the view the address keeps', () => {
  it('opens a folder with a work on the list, one with only units and seats on the org chart, and the rest on the list', () => {
    const work = document('organization/work/order', 'work');
    const role = document('organization/roles/lead', 'role');
    const goal = document('organization/goals/faster', 'goal');
    expect(landingView(overview({ documents: [role, work], workBands: [{ work: work.slug, holds: [], jobs: [] }] }))).toBe('list');
    expect(landingView(overview({ documents: [goal, role] }))).toBe('chart');
    expect(landingView(overview({ documents: [goal] }))).toBe('list');
    expect(landingView(null)).toBe('list');
    expect(viewOfAddress({}, 'chart')).toBe('chart');
    expect(viewOfAddress({}, 'chart', 'list')).toBe('list');
  });

  it('keeps the view the person switched to, and opens Before a meeting for an older address with a room', () => {
    expect(viewOfAddress({ view: 'list' }, 'chart')).toBe('list');
    expect(viewOfAddress({ view: 'chart' }, 'list')).toBe('chart');
    expect(viewOfAddress({ view: 'meeting' }, 'chart')).toBe('meeting');
    expect(viewOfAddress({ room: 'organization/roles/a' }, 'chart')).toBe('meeting');
    expect(viewOfAddress({ room: '' }, 'chart')).toBe('meeting');
  });

  it('writes the room only with Before a meeting', () => {
    expect(addressOfView({ room: 'a,b' }, 'chart', 'a,b')).toEqual({ view: 'chart', room: undefined });
    expect(addressOfView({}, 'meeting', 'a')).toEqual({ view: 'meeting', room: 'a' });
    expect(addressOfView({ view: 'meeting', room: 'a' }, 'list', 'a')).toEqual({ view: 'list', room: undefined });
  });

  it('reads the view back from the address text, and nothing else', () => {
    expect(organizationSearch({ view: 'chart', room: 'a' })).toEqual({ view: 'chart', room: 'a' });
    expect(organizationSearch({ view: 'meeting' })).toEqual({ view: 'meeting' });
    // The report moved to Deliverables; an address naming it opens the folder's own first view.
    expect(organizationSearch({ view: 'report' })).toEqual({});
    expect(organizationSearch({ view: 'floor' })).toEqual({});
    expect(organizationSearch({ document: 'organization/work/claims', says: 'steps' })).toEqual({ document: 'organization/work/claims', says: 'steps' });
  });
});
