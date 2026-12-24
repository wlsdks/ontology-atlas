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
    ['en', en, 'services'],
    ['ja', ja, 'サーバ'],
    ['ja', ja, 'services'],
  ] as const)('finds a row in %s by a word only its keywords hold', (locale, messages, query) => {
    expect(ids(locale, messages, query)).toContain('folder-connectors');
  });
});
