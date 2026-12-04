import { describe, expect, it } from 'vitest';

import { organizationSearch } from '@/shared/lib/navigation/screen-searches';

import { addressOfView, hasPlacesToDraw, viewOfAddress } from './organization-view';

describe('the view the address keeps', () => {
  it('opens a folder with a unit or a seat on the org chart, and one without on the list', () => {
    expect(hasPlacesToDraw([{ type: 'decision' }, { type: 'role' }])).toBe(true);
    expect(hasPlacesToDraw([{ type: 'decision' }, { type: 'goal' }])).toBe(false);
    expect(viewOfAddress({}, true)).toBe('chart');
    expect(viewOfAddress({}, false)).toBe('list');
  });

  it('keeps the view the person switched to, and opens Before a meeting for an older address with a room', () => {
    expect(viewOfAddress({ view: 'list' }, true)).toBe('list');
    expect(viewOfAddress({ view: 'chart' }, false)).toBe('chart');
    expect(viewOfAddress({ view: 'meeting' }, true)).toBe('meeting');
    expect(viewOfAddress({ room: 'organization/roles/a' }, true)).toBe('meeting');
    expect(viewOfAddress({ room: '' }, true)).toBe('meeting');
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
