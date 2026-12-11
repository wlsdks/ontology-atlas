import { render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import enMessages from '../../../../../messages/en.json';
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
const markedCards = () => [...document.querySelectorAll('[data-this-computer]')].map((card) => card.getAttribute('data-testid'));

afterEach(() => vi.restoreAllMocks());

describe('DownloadFilesPage', () => {
  it('marks a Mac visitor card and fills only its DMG', () => {
    renderAs('mac');
    expect(markedCards()).toEqual(['download-card-mac']);
    expect(filledLinks()).toEqual(['download-file-dmg']);
  });

  it('fills the EXE for a Windows visitor, with the unsigned note before it', () => {
    renderAs('windows');
    const card = screen.getByTestId('download-card-windows');
    expect(filledLinks()).toEqual(['download-file-exe']);
    const note = within(card).getByText(/SmartScreen/);
    expect(note.compareDocumentPosition(within(card).getByTestId('download-file-exe')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('tells a Linux visitor today that the release has no Linux file, and fills nothing', () => {
    renderAs('linux');
    expect(markedCards()).toEqual(['download-card-linux']);
    expect(screen.getByTestId('download-card-linux-missing')).toHaveTextContent(`${RELEASE_FILES.tag} has no Linux file`);
    expect(filledLinks()).toEqual([]);
  });

  it('gives a Linux visitor three equal outline buttons, deb, rpm and AppImage, once Linux files ship', () => {
    renderAs('linux', releaseFilesOf(LINUX_RELEASE_SOURCES));
    const card = screen.getByTestId('download-card-linux');
    const buttons = within(card).getAllByRole('link');
    expect(buttons.map((link) => link.getAttribute('data-testid'))).toEqual(['download-file-deb', 'download-file-rpm', 'download-file-appimage']);
    expect(new Set(buttons.map((link) => link.className)).size).toBe(1);
    expect(filledLinks()).toEqual([]);
  });

  it('marks no card for Arm Linux and leads a tablet with the handheld note, keeping every card', () => {
    const arm = renderAs('linuxArm');
    expect(markedCards()).toEqual([]);
    expect(screen.getByTestId('download-shell-linux')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getAllByTestId(/^download-card-(mac|windows|linux)$/)).toHaveLength(3);
    arm.unmount();
    renderAs('androidTablet');
    expect(screen.getByTestId('download-handheld')).toBeInTheDocument();
    expect(markedCards()).toEqual([]);
  });

  it('says an unpublished release is not out yet, on the release line and every card, with no file to check', () => {
    const unpublished = releaseFilesOf({ ...LINUX_RELEASE_SOURCES, macos: { ...LINUX_RELEASE_SOURCES.macos, published: false, publishedAt: null } });
    renderAs('mac', unpublished);
    expect(screen.getByTestId('download-release')).toHaveTextContent(/^v9\.0\.0 · not published yet$/);
    expect(screen.getAllByText('not published yet')).toHaveLength(3);
    expect(screen.queryByTestId('download-check')).toBeNull();
  });

  it('shows every full hash of the release facts', () => {
    renderAs('mac');
    const hashes = within(screen.getByTestId('download-file-table')).getAllByTestId('download-file-sha256');
    expect(hashes.map((cell) => cell.textContent)).toEqual(RELEASE_FILES.files.map((file) => file.sha256));
  });

  it('says the release predates build records only when GitHub answered none for every file', () => {
    const withRecords = (attested: boolean | undefined) => ({
      ...LINUX_RELEASE_SOURCES,
      macos: { ...LINUX_RELEASE_SOURCES.macos, assets: LINUX_RELEASE_SOURCES.macos.assets.map((asset) => ({ ...asset, attested })) },
    });
    const none = renderAs('mac', releaseFilesOf(withRecords(false)));
    expect(screen.getByTestId('download-record-missing')).toHaveTextContent('v9.0.0 was published before');
    expect(screen.queryByText(/gh attestation verify/)).toBeNull();
    none.unmount();
    renderAs('mac', releaseFilesOf(withRecords(undefined)));
    expect(screen.queryByTestId('download-record-missing')).toBeNull();
    expect(screen.queryByText(/gh attestation verify/)).toBeNull();
    expect(within(screen.getByTestId('download-file-row-dmg')).getByText('Unknown')).toBeInTheDocument();
  });

  it('shows the build-record command only for the recorded files of the chosen system', () => {
    renderAs('linux', releaseFilesOf(LINUX_RELEASE_SOURCES));
    const commands = within(screen.getByTestId('download-shell-commands'))
      .getAllByText(/gh attestation verify/)
      .map((line) => line.textContent);
    expect(commands).toEqual([
      'gh attestation verify ~/Downloads/ontology-atlas_9.0.0_amd64.deb --repo wlsdks/ontology-atlas',
      'gh attestation verify ~/Downloads/ontology-atlas_9.0.0_amd64.AppImage --repo wlsdks/ontology-atlas',
    ]);
  });
});
