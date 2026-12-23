import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it } from 'vitest';

import failures from '../../../../messages/en/failures.json';
import { useFailureLookup } from './use-failure-sentence';

const wrapper = ({ children }: { children: ReactNode }) => (
  <IntlProvider locale="en" messages={{ failures }}>
    {children}
  </IntlProvider>
);

describe('useFailureLookup', () => {
  it('reads a code the catalogue holds', () => {
    const { result } = renderHook(() => useFailureLookup(), { wrapper });
    expect(result.current('reveal-failed')).toBe(failures['reveal-failed']);
  });

  it('names the file a sentence is about', () => {
    const { result } = renderHook(() => useFailureLookup(), { wrapper });
    expect(result.current('write-refused', { detail: 'capabilities/pay.md' })).toContain('Not saved: capabilities/pay.md.');
  });

  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty', 'not-a-code'])('reads %s, which only an object inherits, as unknown', (code) => {
    const { result } = renderHook(() => useFailureLookup(), { wrapper });
    expect(result.current(code)).toBeUndefined();
  });
});
