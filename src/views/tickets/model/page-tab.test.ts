import { expect, it } from 'vitest';

import { tabNamed } from './page-tab';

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
