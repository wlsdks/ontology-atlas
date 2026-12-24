import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it } from 'vitest';

import failures from '../../../../messages/en/failures.json';
import { useFailureLookup, useFailureSentence } from './use-failure-sentence';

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

  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty', 'not-a-code'])('reads %s, which only an object inherits, as unknown', (code) => {
    const { result } = renderHook(() => useFailureLookup(), { wrapper });
    expect(result.current(code)).toBeUndefined();
  });
});

describe('useFailureSentence', () => {
  const never = { class: 'outside', retry: { kind: 'never' } } as const;
  const say = (failure: unknown) => renderHook(() => useFailureSentence(), { wrapper }).result.current(failure, 'the general sentence');

  it('reads the failure of an operation by its code', () => {
    expect(say({ ...never, code: 'sent-log-unreadable' })).toEqual({ sentence: failures['sent-log-unreadable'], code: 'sent-log-unreadable', detail: null });
  });

  it.each(['a-code-of-another-build', 'constructor', '', 7])('says the general sentence for the code %j, which this page does not know', (code) => {
    expect(say({ ...never, code }).sentence).toBe('the general sentence');
  });
});
