import { render, screen, within } from '@testing-library/react';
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
const leadLinks = () => within(screen.getByTestId('download-lead')).getAllByRole('link').map((link) => link.getAttribute('data-testid'));
const listedFiles = () => [...screen.getByTestId('download-rows').querySelectorAll('a[data-testid^="download-file-"]')].map((link) => link.getAttribute('href'));
const WITH_LINUX = releaseFilesOf(LINUX_RELEASE_SOURCES);

afterEach(() => {
  vi.restoreAllMocks();
  window.location.hash = '';
});

describe('DownloadFilesPage', () => {
  it('leads with one filled file for a Mac or Windows visitor, with what it needs and what opening it does', () => {
    const mac = renderAs('mac');
    expect(filledLinks()).toEqual(['download-lead-dmg']);
    expect(screen.getByTestId('download-lead')).toHaveTextContent(/Download for Apple Silicon.*Apple Silicon \(M1 or later\).*Applications/);
    mac.unmount();
    renderAs('windows');
    expect(filledLinks()).toEqual(['download-lead-exe']);
    expect(screen.getByTestId('download-lead')).toHaveTextContent(/beta.*Windows.*SmartScreen/);
  });

  it('leads a Linux visitor with three equal buttons, since a browser cannot name the distribution', () => {
    renderAs('linux', WITH_LINUX);
    expect(leadLinks()).toEqual(['download-lead-deb', 'download-lead-rpm', 'download-lead-appimage']);
    expect(new Set(within(screen.getByTestId('download-lead')).getAllByRole('link').map((link) => link.className)).size).toBe(1);
    expect(filledLinks()).toEqual([]);
  });

  it('leads with the sample map where no file runs, and says why', () => {
    const unpublished = releaseFilesOf({ ...LINUX_RELEASE_SOURCES, macos: { ...LINUX_RELEASE_SOURCES.macos, published: false, publishedAt: null } });
    for (const [agent, release, reason] of [
      ['androidTablet', WITH_LINUX, /does not run on this device/],
      ['linuxArm', WITH_LINUX, /x64 computers/],
      ['linux', RELEASE_WITHOUT_LINUX, /has no Linux file/],
      ['linuxArm', RELEASE_WITHOUT_LINUX, /has no Linux file/],
      ['mac', unpublished, /^See a sample map$/],
    ] as const) {
      const view = renderAs(agent, release);
      expect(filledLinks(), agent).toEqual(['download-lead-sample']);
      expect(screen.getByTestId('download-lead'), agent).toHaveTextContent(reason);
      view.unmount();
    }
  });

  it('lists every file of the release in one order, whatever the guess', () => {
    const rows = () => screen.getAllByTestId(/^download-row-(mac|windows|linux|other)$/).map((row) => row.getAttribute('data-testid'));
    for (const agent of ['mac', 'windows', 'linux', 'linuxArm', 'androidTablet'] as const) {
      const view = renderAs(agent, WITH_LINUX);
      expect(rows(), agent).toEqual(['download-row-mac', 'download-row-windows', 'download-row-linux', 'download-row-other']);
      expect(listedFiles(), agent).toEqual(WITH_LINUX.files.map((file) => file.downloadUrl));
      view.unmount();
    }
  });

  it('names the system and size of a quiet file link for assistive technology, and keeps unsigned in view', () => {
    renderAs('mac', WITH_LINUX);
    expect(screen.getByTestId('download-file-deb')).toHaveAccessibleName(/^Download \.deb \d/);
    const row = screen.getByTestId('download-row-windows');
    expect(within(row).getByText(/unsigned$/).closest('details')).toBeNull();
    expect(row.querySelector('summary')).toHaveTextContent(/^Windows: /);
  });

  it('says a release without Linux files has none, with nothing to open in that row', () => {
    renderAs('mac', RELEASE_WITHOUT_LINUX);
    const row = screen.getByTestId('download-row-linux');
    expect(row).toHaveTextContent(`${RELEASE_WITHOUT_LINUX.tag} has no Linux file`);
    expect(row.querySelector('details')).toBeNull();
    expect(screen.getByTestId('download-row-other')).not.toHaveTextContent('Linux');
  });

  it('says an unpublished release is not out yet, on the release line and every row, with no file to check', () => {
    const unpublished = releaseFilesOf({ ...LINUX_RELEASE_SOURCES, macos: { ...LINUX_RELEASE_SOURCES.macos, published: false, publishedAt: null } });
    renderAs('mac', unpublished);
    expect(screen.getByTestId('download-release')).toHaveTextContent(/^v9\.0\.0 · not published yet$/);
    expect(screen.getAllByText('not published yet')).toHaveLength(3);
    expect(listedFiles()).toEqual([]);
    expect(document.querySelector('details')).toBeNull();
  });

  it('opens only the row the address names', () => {
    window.location.hash = '#windows';
    renderAs('mac', WITH_LINUX);
    const open = [...document.querySelectorAll('details')].filter((details) => details.open).map((details) => details.getAttribute('data-testid'));
    expect(open).toEqual(['download-details-windows']);
  });

  it('shows every full hash of the release facts in groups of eight, named whole for assistive technology', () => {
    renderAs('mac', releaseFilesOf(LINUX_RELEASE_SOURCES));
    const hashes = screen.getAllByTestId('download-check-hash');
    const expected = releaseFilesOf(LINUX_RELEASE_SOURCES).files.map((file) => file.sha256);
    expect(hashes.map((hash) => hash.textContent)).toEqual(expected);
    expect(hashes.map((hash) => hash.getAttribute('aria-label'))).toEqual(expected.map((hash) => `SHA-256 ${hash}`));
    expect([...hashes[0]!.children].map((group) => group.textContent?.length)).toEqual(Array(8).fill(8));
  });

  it('says the release predates build records only when GitHub answered none for every file', () => {
    const { macos, windows, linux } = LINUX_RELEASE_SOURCES;
    const withRecords = (attested: boolean | undefined) => ({
      macos: { ...macos, assets: macos.assets.map((asset) => ({ ...asset, attested })) },
      windows: { ...windows, assets: windows.assets.map((asset) => ({ ...asset, attested })) },
      linux: linux && { ...linux, assets: linux.assets.map((asset) => ({ ...asset, attested })) },
    });
    const none = renderAs('mac', releaseFilesOf(withRecords(false)));
    expect(within(screen.getByTestId('download-row-mac')).getByTestId('download-record-missing')).toHaveTextContent('v9.0.0 was published before');
    expect(screen.queryByText(/gh attestation verify/)).toBeNull();
    expect(screen.queryByTestId('download-check-record')).toBeNull();
    none.unmount();
    renderAs('mac', releaseFilesOf(withRecords(undefined)));
    expect(screen.queryByTestId('download-record-missing')).toBeNull();
    expect(screen.queryByText(/gh attestation verify/)).toBeNull();
    expect(within(screen.getByTestId('download-check-file-dmg')).getByTestId('download-check-record')).toHaveTextContent('Build record: Unknown');
  });

  it('shows the build-record command only for the recorded files', () => {
    renderAs('linux', releaseFilesOf(LINUX_RELEASE_SOURCES));
    const commands = within(screen.getByTestId('download-check-linux'))
      .getAllByText(/gh attestation verify/)
      .map((line) => line.textContent);
    expect(commands).toEqual([
      'gh attestation verify ~/Downloads/ontology-atlas_9.0.0_amd64.deb --repo wlsdks/ontology-atlas',
      'gh attestation verify ~/Downloads/ontology-atlas_9.0.0_amd64.AppImage --repo wlsdks/ontology-atlas',
    ]);
  });
});
