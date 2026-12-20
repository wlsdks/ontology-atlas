import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import enMessages from '../../../../messages/en.json';
import enDownload from '../../../../messages/en/download.json';
import jaDownload from '../../../../messages/ja/download.json';
import koDownload from '../../../../messages/ko/download.json';
import zhDownload from '../../../../messages/zh/download.json';
import { RELEASE_VERSION } from '../lib/release/release-facts';
import { storeExample } from '../model/gateway-screens';
import { DownloadPage } from './DownloadPage';
import { TrustLine } from './release/TrustLine';

vi.mock('@/features/locale-switch', () => ({
  LocaleSwitch: () => <div data-testid="locale-switch" />,
}));

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
vi.mock("@/shared/lib/navigation/use-committed-address", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/navigation/use-committed-address")>()),
  useCommittedAddress: () => ({ pathname: mocks.pathname, searchString: "" }),
}));

// Both publication states are exercised: the public site serves the unpublished one until a tag ships.
const mocks = vi.hoisted(() => ({
  pathname: '/download',
  release: {
    published: false,
    prerelease: false,
    tag: 'v1.0.0',
    publishedAt: null as string | null,
    releaseUrl: 'https://github.com/wlsdks/ontology-atlas/releases',
    assets: [] as Array<{
      arch: 'aarch64';
      fileName: string;
      sizeBytes: number;
      sha256: string;
      downloadUrl: string;
    }>,
  },
  windowsRelease: {
    published: false,
    prerelease: false,
    tag: 'v1.0.0',
    publishedAt: null as string | null,
    releaseUrl: 'https://github.com/wlsdks/ontology-atlas/releases',
    assets: [] as Array<{
      arch: 'x64';
      fileName: string;
      sizeBytes: number;
      sha256: string;
      downloadUrl: string;
      signed: false;
    }>,
  },
}));

vi.mock('../model/macos-release.generated', () => ({
  get MACOS_RELEASE() {
    return mocks.release;
  },
  get WINDOWS_RELEASE() {
    return mocks.windowsRelease;
  },
  LINUX_RELEASE: {
    published: false,
    prerelease: false,
    tag: 'v1.0.0',
    publishedAt: null,
    releaseUrl: 'https://github.com/wlsdks/ontology-atlas/releases',
    assets: [],
  },
}));

const AARCH64_SHA = 'a'.repeat(64);

function publishRelease() {
  mocks.release = {
    published: true,
    prerelease: false,
    tag: `v${RELEASE_VERSION}`,
    publishedAt: '2026-07-27T00:00:00Z',
    releaseUrl: `https://github.com/wlsdks/ontology-atlas/releases/tag/v${RELEASE_VERSION}`,
    assets: [
      {
        arch: 'aarch64',
        fileName: `ontology-atlas_${RELEASE_VERSION}_aarch64.dmg`,
        sizeBytes: 13_002_342,
        sha256: AARCH64_SHA,
        downloadUrl: `https://github.com/wlsdks/ontology-atlas/releases/download/v${RELEASE_VERSION}/ontology-atlas_${RELEASE_VERSION}_aarch64.dmg`,
      },
    ],
  };
}

function publishWindowsRelease() {
  mocks.windowsRelease = {
    published: true,
    prerelease: true,
    tag: `v${RELEASE_VERSION}`,
    publishedAt: '2026-08-01T00:00:00Z',
    releaseUrl: `https://github.com/wlsdks/ontology-atlas/releases/tag/v${RELEASE_VERSION}`,
    assets: [
      {
        arch: 'x64',
        fileName: `ontology-atlas_${RELEASE_VERSION}_windows_x64-setup.exe`,
        sizeBytes: 21_500_000,
        sha256: 'c'.repeat(64),
        downloadUrl: `https://github.com/wlsdks/ontology-atlas/releases/download/v${RELEASE_VERSION}/ontology-atlas_${RELEASE_VERSION}_windows_x64-setup.exe`,
        signed: false,
      },
    ],
  };
}

const IntlWrapper = ({ children }: { children: ReactNode }) => (
  <IntlProvider locale="en" messages={enMessages}>
    {children}
  </IntlProvider>
);

function renderDownloadPage() {
  return render(<IntlWrapper>{<DownloadPage />}</IntlWrapper>);
}

const DOWNLOAD_CATALOGUES = { en: enDownload, ko: koDownload, ja: jaDownload, zh: zhDownload };

describe('DownloadPage', () => {
  beforeEach(() => {
    mocks.release = {
      published: false,
      prerelease: false,
      // Deliberately stale, as the generated file is between releases, so mixing sources shows.
      tag: 'v0.9.0-stale',
      publishedAt: null,
      releaseUrl: 'https://github.com/wlsdks/ontology-atlas/releases',
      assets: [],
    };
    mocks.windowsRelease = {
      published: false,
      prerelease: false,
      tag: 'v0.9.0-stale',
      publishedAt: null,
      releaseUrl: 'https://github.com/wlsdks/ontology-atlas/releases',
      assets: [],
    };
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });
    // jsdom names the host OS in its user agent, so a Linux CI runner would read as a Linux visitor.
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
      configurable: true,
    });
  });

  afterEach(() => {
    delete (navigator as { userAgent?: string }).userAgent;
  });

  it('marks the Windows file unsigned wherever it is offered', () => {
    publishRelease();
    publishWindowsRelease();
    renderDownloadPage();

    for (const scope of ['hero', 'closing'] as const) {
      expect(screen.getByTestId(`gateway-${scope}-windows`)).toHaveTextContent(enMessages.download.windowsUnsignedShort);
    }
  });

  it('keeps the claims a cut must not take: what leaves the computer, the declared line, the path before writing', () => {
    renderDownloadPage();

    const { open, steps, leaves } = enMessages.download;
    const main = screen.getByRole('main');
    for (const row of Object.values(leaves.rows)) {
      expect(main).toHaveTextContent(row.what);
      expect(main).toHaveTextContent(row.where);
    }
    expect(main).toHaveTextContent(open.lines);
    for (const { title, body } of [steps.folder, steps.agent, steps.commit]) {
      expect(main).toHaveTextContent(title);
      expect(main).toHaveTextContent(body);
    }
    expect(screen.getByTestId('gateway-leaves-guide')).toHaveTextContent('Data, privacy and safety');
  });

  it('tells a Linux visitor with a Linux file what checked it, never Apple', () => {
    render(
      <IntlWrapper>
        <TrustLine testId="trust" windowsPrimary={false} linuxPrimary handheld={false} />
      </IntlWrapper>,
    );
    expect(screen.getByTestId('trust')).toHaveTextContent(enMessages.download.trustLineLinux);
    expect(screen.getByTestId('trust')).not.toHaveTextContent(/Apple/);
  });

  /* The headline is typed text in each language; the capture run's record is what makes it true. */
  it.each(Object.entries(DOWNLOAD_CATALOGUES))('states the example commit\'s own counts in the headline (%s)', (locale, { hero }) => {
    const { files, concepts } = storeExample(locale);
    expect(hero.titleLine1.match(/\d+/g)).toEqual([String(files.length)]);
    expect(hero.titleLine2.match(/\d+/g)).toEqual([String(concepts.length)]);
  });
});
