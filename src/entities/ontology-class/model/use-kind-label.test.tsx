import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it } from 'vitest';
import en from '../../../../messages/en.json';
import ko from '../../../../messages/ko.json';
import { useOntologyKindLabel } from './use-kind-label';

function labelsIn(locale: string, messages: Record<string, unknown>) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <IntlProvider locale={locale} messages={messages}>
      {children}
    </IntlProvider>
  );
  const { result } = renderHook(() => useOntologyKindLabel(), { wrapper });
  return (kind: string) => result.current(kind);
}

describe('useOntologyKindLabel', () => {
  // The screen uses the words developers say; the files keep the value `element`.
  it('names the file values capability and element in the words developers use', () => {
    const english = labelsIn('en', en);
    const korean = labelsIn('ko', ko);
    expect([english('capability'), english('element')]).toEqual(['Capability', 'Component']);
    expect([korean('capability'), korean('element')]).toEqual(['기능', '컴포넌트']);
  });

  it('shows a kind it does not know as the file wrote it', () => {
    expect(labelsIn('en', en)('component')).toBe('component');
  });
});
