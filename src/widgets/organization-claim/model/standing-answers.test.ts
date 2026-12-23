import { expect, it } from 'vitest';

import { ownSummary } from './standing-answers';

it('leaves out a summary that only repeats the title', () => {
  expect(ownSummary({ title: 'Send the report', summary: 'Send the report ' })).toBeNull();
  expect(ownSummary({ title: 'Send the report', summary: '' })).toBeNull();
  expect(ownSummary({ title: 'Send the report', summary: 'Every Monday, to finance' })).toBe('Every Monday, to finance');
});
