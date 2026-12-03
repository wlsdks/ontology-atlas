import { describe, expect, it } from 'vitest';

import { listboxOptionId } from './listbox-option-id';

describe('listboxOptionId', () => {
  it('gives keys that differ only outside ASCII letters different ids', () => {
    const keys = ['capabilities/결제:12', 'capabilities/환불:12', 'a/b:1', 'a-b:1', 'a_b:1', 'a_2f_b:1'];
    expect(new Set(keys.map(listboxOptionId)).size).toBe(keys.length);
  });

  it('is a valid id: no space, starting with a letter', () => {
    expect(listboxOptionId('capabilities/결제:raised')).toMatch(/^unknown-[\w-]+$/);
  });
});
