import { describe, expect, it } from 'vitest';
import { OPENED_FROM_NEEDS_YOU, OPENED_FROM_REVIEW, OPENED_FROM_WIKI, openedFromProject } from '@/entities/docs-vault';
import { buildTopologyReturnMarker } from '@/entities/knowledge-graph';
import type { AppAddress } from '@/shared/lib/navigation/app-address';

import { documentReturn } from './document-return';

const map = (search?: Record<string, string>): AppAddress => ({ to: '/$locale/topology/', ...(search ? { search } : {}) });

describe('documentReturn', () => {
  it('goes back to the screen the document was opened from', () => {
    expect(documentReturn(OPENED_FROM_REVIEW, map({ p: 'capability:pay' }), false)).toEqual({ to: 'review', address: { to: '/$locale/changes/' } });
    expect(documentReturn(OPENED_FROM_NEEDS_YOU, map({ p: 'capability:pay' }), false)).toEqual({ to: 'needsYou', address: { to: '/$locale/for-you/' } });
    expect(documentReturn(OPENED_FROM_WIKI, map({ p: 'capability:pay' }), false)).toEqual({ to: 'wiki', address: { to: '/$locale/library/' } });
    expect(documentReturn(openedFromProject('shop'), map(), false)).toEqual({ to: 'domains', address: { to: '/$locale/project/fallback/', search: { slug: 'shop' } } });
  });

  it('goes back to the map as it was left, or with the concept it came from when another is selected there', () => {
    const inTheLens = map({ p: 'capability:ship', lens: 'workarounds' });
    const back = (address: AppAddress) => ({ to: 'map', address });
    expect(documentReturn(null, inTheLens, false)).toEqual(back(inTheLens));
    expect(documentReturn(buildTopologyReturnMarker('capabilities/ship'), inTheLens, false)).toEqual(back(inTheLens));
    expect(documentReturn(buildTopologyReturnMarker('capabilities/pay'), inTheLens, false)).toEqual(back(map({ p: 'capability:pay' })));
    expect(documentReturn(null, map({ lens: 'workarounds', lensPlace: 'folder:src/legacy' }), false)).toEqual(back(map({ lens: 'workarounds', lensPlace: 'folder:src/legacy' })));
    expect(documentReturn('nonsense', map(), false)).toEqual(back(map()));
  });

  it('goes back to the map of an organization folder, which has no concept map', () => {
    expect(documentReturn(null, map(), true)).toEqual({ to: 'map', address: { to: '/$locale/organization-map/' } });
    expect(documentReturn(buildTopologyReturnMarker('capabilities/pay'), map({ p: 'capability:ship' }), true).address.to).toBe('/$locale/organization-map/');
    expect(documentReturn(OPENED_FROM_NEEDS_YOU, map(), true).to).toBe('needsYou');
  });
});
