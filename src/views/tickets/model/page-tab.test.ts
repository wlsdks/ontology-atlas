import { expect, it } from 'vitest';

import { groupShown, tabNamed } from './page-tab';

it.each([
  ['nothing', {}, undefined],
  ['a ticket', { ticket: 'T-4' }, 'list'],
  ['a page that is no ticket', { view: 'new' }, 'list'],
  ['a concept', { place: 'capabilities/pay' }, 'list'],
  ['the tab', { tab: 'relations' }, 'relations'],
  ['the tab over a kept concept', { tab: 'relations', place: 'capabilities/pay' }, 'relations'],
  ['the page the tab took the place of', { view: 'left-again', about: 'speed' }, 'relations'],
] as const)('reads the tab from an address with %s', (_, search, tab) => {
  expect(tabNamed(search)).toBe(tab);
});

it('shows the group that is named, and the first where it is gone', () => {
  const group = (about: string) => ({ about, tickets: 3, lines: [] });
  const keeps = { groups: [group('speed'), group('Windows')] };
  expect(groupShown(keeps, 'Windows')?.about).toBe('Windows');
  expect(groupShown(keeps, 'gone')?.about).toBe('speed');
  expect(groupShown({ groups: [] }, 'speed')).toBeUndefined();
});
