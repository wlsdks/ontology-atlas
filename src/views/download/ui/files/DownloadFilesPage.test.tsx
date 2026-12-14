import { fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import enMessages from '../../../../../messages/en.json';
import { MACOS_RELEASE, WINDOWS_RELEASE } from '../../model/macos-release.generated';
import { releaseFilesOf, RELEASE_FILES } from '../../lib/release/release-files';
import { LINUX_RELEASE_SOURCES } from '../../lib/release/release-files.fixture';
import { DownloadFilesPage } from './DownloadFilesPage';

vi.mock('@/features/locale-switch', () => ({ LocaleSwitch: () => <div data-testid="locale-switch" /> }));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));
vi.mock('@/shared/lib/navigation/use-committed-address', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/navigation/use-committed-address')>()),
  useCommittedAddress: () => ({ pathname: '/download', searchString: '' }),
}));

const USER_AGENTS = {
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  linux: 'Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0',
  linuxArm: 'Mozilla/5.0 (X11; Linux aarch64; rv:127.0) Gecko/20100101 Firefox/127.0',
  androidTablet: 'Mozilla/5.0 (Linux; Android 14; SM-X910) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
} as const;

/** The committed macOS and Windows facts without Linux files, whatever the committed Linux facts say. */
const RELEASE_WITHOUT_LINUX = releaseFilesOf({ macos: MACOS_RELEASE, windows: WINDOWS_RELEASE });

function renderAs(agent: keyof typeof USER_AGENTS, release = RELEASE_FILES) {
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(USER_AGENTS[agent]);
  return render(
    <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
      <DownloadFilesPage releaseNote={{ title: 'Atlas runs on Linux', anchor: 'entry' }} release={release} />
    </IntlProvider>,
  );
}

/** The page's one filled control wears the primary plane. */
const filledLinks = () => [...document.querySelectorAll('a[class*="--color-indigo-brand"]')].map((link) => link.getAttribute('data-testid'));
const markedRows = () => [...document.querySelectorAll('[data-this-computer]')].map((row) => row.getAttribute('data-testid'));

afterEach(() => vi.restoreAllMocks());

describe('DownloadFilesPage', () => {
  it('marks a Mac visitor row and fills only its DMG', () => {
    renderAs('mac');
    expect(markedRows()).toEqual(['download-row-mac']);
    expect(filledLinks()).toEqual(['download-file-dmg']);
  });

  it('fills the EXE for a Windows visitor, with the unsigned note before it', () => {
    renderAs('windows');
    const row = screen.getByTestId('download-row-windows');
    expect(filledLinks()).toEqual(['download-file-exe']);
    const note = within(row).getByText(/SmartScreen/);
    expect(note.compareDocumentPosition(within(row).getByTestId('download-file-exe')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps the rows in one order with one this-computer label each, whatever the guess', () => {
    const rowOrder = () => screen.getAllByTestId(/^download-row-(mac|windows|linux|other)$/).map((row) => row.getAttribute('data-testid'));
    const order = ['download-row-mac', 'download-row-windows', 'download-row-linux', 'download-row-other'];
    for (const agent of ['mac', 'windows', 'linux', 'androidTablet'] as const) {
      const view = renderAs(agent);
      expect(rowOrder(), agent).toEqual(order);
      expect(screen.getAllByText('This computer'), agent).toHaveLength(3);
      view.unmount();
    }
  });

  it('tells a Linux visitor that a release without Linux files has none, and fills nothing', () => {
    renderAs('linux', RELEASE_WITHOUT_LINUX);
    expect(markedRows()).toEqual(['download-row-linux']);
    expect(screen.getByTestId('download-row-linux-missing')).toHaveTextContent(`${RELEASE_WITHOUT_LINUX.tag} has no Linux file`);
    expect(within(screen.getByTestId('download-row-linux')).queryByText(/AppImage/)).toBeNull();
    expect(filledLinks()).toEqual([]);
  });

  it('leaves Linux to its own row, with or without Linux files in the release', () => {
    const withoutLinux = renderAs('mac', RELEASE_WITHOUT_LINUX);
    expect(screen.getByTestId('download-row-other')).not.toHaveTextContent('Linux');
    expect(screen.getByTestId('download-row-linux')).toHaveTextContent('has no Linux file');
    withoutLinux.unmount();
    renderAs('mac', releaseFilesOf(LINUX_RELEASE_SOURCES));
    expect(screen.getByTestId('download-row-other')).toHaveTextContent(/^Other devices/);
    expect(screen.getByTestId('download-row-other')).not.toHaveTextContent('Linux');
  });

  it('gives a Linux visitor three equal outline buttons, deb, rpm and AppImage, once Linux files ship', () => {
    renderAs('linux', releaseFilesOf(LINUX_RELEASE_SOURCES));
    const row = screen.getByTestId('download-row-linux');
    const buttons = within(row).getAllByRole('link');
    expect(buttons.map((link) => link.getAttribute('data-testid'))).toEqual(['download-file-deb', 'download-file-rpm', 'download-file-appimage']);
    expect(new Set(buttons.map((link) => link.className)).size).toBe(1);
    expect(filledLinks()).toEqual([]);
  });

  it('marks no row for Arm Linux and leads a tablet with the handheld note, keeping every row', () => {
    const arm = renderAs('linuxArm');
    expect(markedRows()).toEqual([]);
    expect(screen.getByTestId('download-shell-linux')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getAllByTestId(/^download-row-(mac|windows|linux)$/)).toHaveLength(3);
    arm.unmount();
    renderAs('androidTablet');
    expect(screen.getByTestId('download-handheld')).toBeInTheDocument();
    expect(markedRows()).toEqual([]);
  });

  it('says an unpublished release is not out yet, on the release line and every row, with no file to check', () => {
    const unpublished = releaseFilesOf({ ...LINUX_RELEASE_SOURCES, macos: { ...LINUX_RELEASE_SOURCES.macos, published: false, publishedAt: null } });
    renderAs('mac', unpublished);
    expect(screen.getByTestId('download-release')).toHaveTextContent(/^v9\.0\.0 · not published yet$/);
    expect(screen.getAllByText('not published yet')).toHaveLength(3);
    expect(screen.queryByTestId('download-check')).toBeNull();
  });

  it('shows every full hash of the release facts in groups of eight, named whole for assistive technology', () => {
    renderAs('mac', releaseFilesOf(LINUX_RELEASE_SOURCES));
    const hashes = screen.getAllByTestId('download-check-hash');
    const expected = releaseFilesOf(LINUX_RELEASE_SOURCES).files.map((file) => file.sha256);
    expect(hashes.map((hash) => hash.textContent)).toEqual(expected);
    expect(hashes.map((hash) => hash.getAttribute('aria-label'))).toEqual(expected.map((hash) => `SHA-256 ${hash}`));
    expect([...hashes[0]!.children].map((group) => group.textContent?.length)).toEqual(Array(8).fill(8));
  });

  it('shows only the chosen system once scripts run, and the Linux panel names its three files', () => {
    renderAs('linux', releaseFilesOf(LINUX_RELEASE_SOURCES));
    const panel = (shell: string) => screen.getByTestId(`download-check-panel-${shell}`);
    expect(panel('mac')).not.toBeVisible();
    expect(panel('windows')).not.toBeVisible();
    expect(within(panel('linux')).getAllByTestId(/^download-check-file-/).map((file) => file.getAttribute('data-testid'))).toEqual([
      'download-check-file-deb',
      'download-check-file-rpm',
      'download-check-file-appimage',
    ]);
    fireEvent.click(screen.getByTestId('download-shell-mac'));
    expect(panel('mac')).toBeVisible();
    expect(panel('linux')).not.toBeVisible();
  });

  it('says the release predates build records only when GitHub answered none for every file', () => {
    const { macos, windows, linux } = LINUX_RELEASE_SOURCES;
    const withRecords = (attested: boolean | undefined) => ({
      macos: { ...macos, assets: macos.assets.map((asset) => ({ ...asset, attested })) },
      windows: { ...windows, assets: windows.assets.map((asset) => ({ ...asset, attested })) },
      linux: linux && { ...linux, assets: linux.assets.map((asset) => ({ ...asset, attested })) },
    });
    const none = renderAs('mac', releaseFilesOf(withRecords(false)));
    expect(screen.getByTestId('download-record-missing')).toHaveTextContent('v9.0.0 was published before');
    expect(screen.queryByText(/gh attestation verify/)).toBeNull();
    expect(screen.queryByTestId('download-check-record')).toBeNull();
    none.unmount();
    renderAs('mac', releaseFilesOf(withRecords(undefined)));
    expect(screen.queryByTestId('download-record-missing')).toBeNull();
    expect(screen.queryByText(/gh attestation verify/)).toBeNull();
    expect(within(screen.getByTestId('download-check-file-dmg')).getByTestId('download-check-record')).toHaveTextContent('Build record: Unknown');
  });

  it('shows the build-record command only for the recorded files of the chosen system', () => {
    renderAs('linux', releaseFilesOf(LINUX_RELEASE_SOURCES));
    const commands = within(screen.getByTestId('download-check-panel-linux'))
      .getAllByText(/gh attestation verify/)
      .map((line) => line.textContent);
    expect(commands).toEqual([
      'gh attestation verify ~/Downloads/ontology-atlas_9.0.0_amd64.deb --repo wlsdks/ontology-atlas',
      'gh attestation verify ~/Downloads/ontology-atlas_9.0.0_amd64.AppImage --repo wlsdks/ontology-atlas',
    ]);
  });
});
