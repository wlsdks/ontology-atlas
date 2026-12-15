import { describe, expect, it } from 'vitest';

import { errorRepair, providerDetailOf } from './turn-error';

describe('providerDetailOf', () => {
  it('returns the provider sentence the notice carries in brackets', () => {
    expect(providerDetailOf('Something went wrong. (The server had an error.)', 'Something went wrong.')).toBe('The server had an error.');
  });

  it('returns nothing when the notice is the sentence alone', () => {
    expect(providerDetailOf('Something went wrong.', 'Something went wrong.')).toBeNull();
  });
});

describe('errorRepair', () => {
  it.each([
    ['rejected', 'openModels'],
    ['cloud-model', 'openModels'],
    ['rate-limited', 'askAgain'],
    ['network-failed', 'askAgain'],
  ] as const)('repairs %s by %s', (code, repair) => {
    expect(errorRepair(code)).toBe(repair);
  });
});
