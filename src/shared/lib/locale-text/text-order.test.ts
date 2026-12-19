import { expect, it } from 'vitest';

import { compareText, nameOrder } from './text-order';

it('puts Hangul before Latin only for a Korean reader, and never in the fixed order', () => {
  const names = ['결제', 'Billing'];
  expect(names.toSorted(nameOrder('ko'))).toEqual(['결제', 'Billing']);
  expect(names.toSorted(nameOrder('en'))).toEqual(['Billing', '결제']);
  expect(names.toSorted(compareText)).toEqual(['Billing', '결제']);
});
