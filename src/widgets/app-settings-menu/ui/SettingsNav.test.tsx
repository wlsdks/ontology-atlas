import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en.json';
import ja from '../../../../messages/ja.json';
import { searchSettings } from '../model/settings-search';
import { useSettingsSearchItems } from './SettingsNav';

function searchItems(locale: string, messages: Record<string, unknown>) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <IntlProvider locale={locale} messages={messages}>
      {children}
    </IntlProvider>
  );
  return renderHook(useSettingsSearchItems, { wrapper }).result.current;
}

const ids = (locale: string, messages: Record<string, unknown>, query: string) =>
  searchSettings(searchItems(locale, messages), query).map((result) => result.id);

describe('useSettingsSearchItems', () => {
  it.each([
    ['en', en, 'dock'],
    ['en', en, 'notification'],
    ['ja', ja, 'ドック'],
    ['ja', ja, 'notification'],
  ] as const)('finds the background notification rows in %s by the word %s', (locale, messages, query) => {
    const found = ids(locale, messages, query);
    expect(found).toContain('attention-system-notification');
    if (query !== 'notification') expect(found).toContain('attention-dock');
  });

  it('finds every moment that can call the person back by a moment word', () => {
    expect(ids('en', en, 'waiting')).toEqual(
      expect.arrayContaining(['attention-waiting', 'attention-finished', 'attention-failed']),
    );
  });
});
