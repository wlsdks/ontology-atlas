import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../../../messages/en.json';
import ko from '../../../../../messages/ko.json';
import ja from '../../../../../messages/ja.json';
import zh from '../../../../../messages/zh.json';
import { oldestSystem } from '../../lib/release/release-facts';
import { releaseFilesOf } from '../../lib/release/release-files';
import { LINUX_RELEASE_SOURCES } from '../../lib/release/release-files.fixture';
import { GetFile } from './GetFile';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

const WITH_LINUX = releaseFilesOf(LINUX_RELEASE_SOURCES);
const show = (visitor: Pick<Parameters<typeof GetFile>[0], 'thisComputer' | 'noFile'>, release = WITH_LINUX) =>
  render(
    <IntlProvider locale="en" messages={en} timeZone="UTC">
      <GetFile {...visitor} release={release} testId="own" />
    </IntlProvider>,
  );

afterEach(() => vi.restoreAllMocks());

it("downloads a Mac's file here and sends the others to the terms their files have", () => {
  const mac = show({ thisComputer: 'mac', noFile: null });
  expect(screen.getByTestId('own-file').getAttribute('href')).toMatch(/\.dmg$/);
  mac.unmount();
  for (const [thisComputer, place] of [['windows', '#files'], ['linux', '#linux']] as const) {
    const other = show({ thisComputer, noFile: null });
    expect(screen.getByTestId('own-file').getAttribute('href')).toContain(`/download/${place}`);
    other.unmount();
  }
});

it('says why a phone gets no file, and still leads to every file', () => {
  show({ thisComputer: null, noFile: 'handheld' });
  expect(screen.queryByTestId('own-file')).toBeNull();
  expect(screen.getByText(en.download.files.handheld)).toBeVisible();
  expect(screen.getByTestId('own-others')).toBeVisible();
});

it('names the oldest macOS the released app runs on', () => {
  for (const messages of [en, ko, ja, zh]) expect(messages.overview.end.free).toContain(oldestSystem('mac'));
});
