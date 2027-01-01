import { render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import enMessages from '../../../../../messages/en.json';
import { releaseFilesOf, RELEASE_FILES } from '../../lib/release/release-files';
import { LINUX_RELEASE_SOURCES } from '../../lib/release/release-files.fixture';
import { DownloadFilesPage } from './DownloadFilesPage';

// The pictures have tests of their own; jsdom paints no canvas and sees nothing come into view.
vi.mock('../opening/scenes', () => ({ fetchScene: () => new Promise(() => {}) }));
vi.mock('../window/ShownWindow', () => ({ ShownWindow: () => null }));
vi.mock('../core/CoreParts', () => ({ CoreParts: () => null }));
vi.mock('@/features/locale-switch', () => ({ LocaleSwitch: () => <div data-testid="locale-switch" /> }));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));
vi.mock('@/shared/lib/navigation/use-committed-address', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/navigation/use-committed-address')>()),
  useCommittedAddress: () => ({ pathname: '/download', searchString: '' }),
}));

const USER_AGENTS = {
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
  linux: 'Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0',
  linuxArm: 'Mozilla/5.0 (X11; Linux aarch64; rv:127.0) Gecko/20100101 Firefox/127.0',
  unknown: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
  phone: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
} as const;

function renderAs(agent: keyof typeof USER_AGENTS, release = RELEASE_FILES) {
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(USER_AGENTS[agent]);
  return render(
    <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
      <DownloadFilesPage releaseNote={{ title: 'Atlas runs on Linux', anchor: 'entry' }} release={release} />
    </IntlProvider>,
  );
}

afterEach(() => vi.restoreAllMocks());

describe('DownloadFilesPage', () => {
  it.each([
    ['mac', ['dmg'], 'On a Mac, move it to Applications'],
    ['windows', ['exe'], 'On Windows, run the installer'],
    ['linux', ['deb', 'rpm', 'appimage'], 'On Linux, install or run the file'],
    ['linuxArm', [], 'On a Mac, move it to Applications'],
    ['unknown', [], 'On a Mac, move it to Applications'],
    ['phone', [], 'Open the link and install Atlas'],
  ] as const)('on %s, fills the files that run there and tells the first step that fits', (agent, filled, step) => {
    renderAs(agent, releaseFilesOf(LINUX_RELEASE_SOURCES));
    const own = document.querySelectorAll('[data-this-computer] a[data-testid^="download-file-"]');
    expect([...own].map((button) => button.getAttribute('data-testid'))).toEqual(filled.map((format) => `download-file-${format}`));
    expect(screen.queryByTestId('download-hero-none') === null).toBe(filled.length > 0);
    expect(within(screen.getByTestId('download-next')).getByText(step)).toBeInTheDocument();
  });

  it('tells how each file is installed once, in the step or beside the system it is for', () => {
    renderAs('windows', releaseFilesOf(LINUX_RELEASE_SOURCES));
    for (const how of [/drag the app to Applications/, /choose More info, then Run anyway/, /make the AppImage executable/]) {
      expect(screen.getAllByText(how)).toHaveLength(1);
    }
  });

  it('gives no steps for a file before the release is published', () => {
    renderAs('mac', { ...RELEASE_FILES, published: false, files: [], publishedAt: null });
    expect(screen.queryByTestId('download-files')).toBeNull();
    expect(screen.queryByTestId('download-next')).toBeNull();
    expect(screen.getAllByText(/not published yet/).length).toBeGreaterThan(0);
  });

  it('says a system has no file in this release, without a dead button, and names the Mac in the step it tells instead', () => {
    const { macos, windows } = LINUX_RELEASE_SOURCES;
    renderAs('linux', releaseFilesOf({ macos, windows }));
    expect(screen.getByTestId('download-missing-linux')).toHaveTextContent('No Linux file in this version');
    expect(screen.queryByTestId('download-file-deb')).toBeNull();
    expect(within(screen.getByTestId('download-next')).getByText('On a Mac, move it to Applications')).toBeInTheDocument();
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
