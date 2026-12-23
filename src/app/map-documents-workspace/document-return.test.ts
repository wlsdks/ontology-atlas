import { describe, expect, it } from 'vitest';
import { OPENED_FROM_NEEDS_YOU, OPENED_FROM_REVIEW, openedFromProject } from '@/entities/docs-vault';
import { buildTopologyReturnMarker } from '@/entities/knowledge-graph';
import { documentReturn } from './document-return';

describe('documentReturn', () => {
  it('goes back to the screen the document was opened from', () => {
    expect(documentReturn(OPENED_FROM_REVIEW, 'capability:pay', false)).toEqual({ to: 'review', address: { to: '/$locale/changes/' } });
    expect(documentReturn(OPENED_FROM_NEEDS_YOU, 'capability:pay', false)).toEqual({ to: 'needsYou', address: { to: '/$locale/for-you/' } });
    expect(documentReturn(openedFromProject('shop'), null, false)).toEqual({ to: 'domains', address: { to: '/$locale/project/fallback/', search: { slug: 'shop' } } });
  });

  it('goes back to the map with the concept it came from selected, else the one the map still holds', () => {
    const back = (concept: string) => ({ to: 'map', address: { to: '/$locale/topology/', search: { p: concept } } });
    expect(documentReturn(buildTopologyReturnMarker('capabilities/pay'), 'capability:ship', false)).toEqual(back('capability:pay'));
    expect(documentReturn(null, 'capability:ship', false)).toEqual(back('capability:ship'));
    expect(documentReturn('nonsense', null, false)).toEqual({ to: 'map', address: { to: '/$locale/topology/' } });
  });

  it('goes back to the map of an organization folder, which has no concept map', () => {
    expect(documentReturn(null, null, true)).toEqual({ to: 'map', address: { to: '/$locale/organization-map/' } });
    expect(documentReturn(buildTopologyReturnMarker('capabilities/pay'), 'capability:ship', true).address.to).toBe('/$locale/organization-map/');
    expect(documentReturn(OPENED_FROM_NEEDS_YOU, null, true).to).toBe('needsYou');
  });
});
