import { describe, expect, it } from 'vitest';
import { OPENED_FROM_NEEDS_YOU, OPENED_FROM_REVIEW, openedFromProject } from '@/entities/docs-vault';
import { buildTopologyReturnMarker } from '@/entities/knowledge-graph';
import { documentReturn } from './document-return';

describe('documentReturn', () => {
  it('goes back to the screen the document was opened from', () => {
    expect(documentReturn(OPENED_FROM_REVIEW, 'capability:pay')).toEqual({ to: 'review', address: { to: '/$locale/changes/' } });
    expect(documentReturn(OPENED_FROM_NEEDS_YOU, 'capability:pay')).toEqual({ to: 'needsYou', address: { to: '/$locale/for-you/' } });
    expect(documentReturn(openedFromProject('shop'), null)).toEqual({ to: 'domains', address: { to: '/$locale/project/fallback/', search: { slug: 'shop' } } });
  });

  it('goes back to the map with the concept it came from selected, else the one the map still holds', () => {
    const back = (concept: string) => ({ to: 'map', address: { to: '/$locale/topology/', search: { p: concept } } });
    expect(documentReturn(buildTopologyReturnMarker('capabilities/pay'), 'capability:ship')).toEqual(back('capability:pay'));
    expect(documentReturn(null, 'capability:ship')).toEqual(back('capability:ship'));
    expect(documentReturn('nonsense', null)).toEqual({ to: 'map', address: { to: '/$locale/topology/' } });
  });
});
