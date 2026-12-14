import { render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import enMessages from '../../../../messages/en.json';
import enDownload from '../../../../messages/en/download.json';
import jaDownload from '../../../../messages/ja/download.json';
import koDownload from '../../../../messages/ko/download.json';
import zhDownload from '../../../../messages/zh/download.json';
import { GITHUB_REPO_URL } from '@/shared/config/site/social-links';
import { RELEASE_VERSION } from '../lib/release/release-facts';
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

function filledIds() {
  return Array.from(
    document.querySelectorAll('a[class*="--color-indigo-brand"], button[class*="--color-indigo-brand"]'),
  ).map((domElement) => domElement.getAttribute('data-testid'));
}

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

  describe('before a release is published', () => {
    it('names no version and no file facts, leaving them to /download', () => {
      renderDownloadPage();

      const main = screen.getByRole('main');
      expect(main).not.toHaveTextContent(`v${RELEASE_VERSION}`);
      expect(main).not.toHaveTextContent('v0.9.0-stale');
      expect(main).not.toHaveTextContent(/SHA-256/);
      expect(screen.getByTestId('gateway-hero-all-files')).toHaveAttribute('href', '/download/');
    });

    it('makes the sample map the strongest action while nothing is published', () => {
      renderDownloadPage();

      const primary = screen.getByTestId('gateway-hero-cta');
      // Not `/`, which is this page again.
      expect(primary).toHaveAttribute('href', '/sample/');
      expect(primary).toHaveTextContent(/See a sample map/i);
      expect(primary.className).toMatch(/--color-indigo-brand/);
      expect(filledIds()).toEqual(['gateway-hero-cta', 'gateway-closing-cta']);
    });

    it('keeps operator-only release-pipeline status off the public page', () => {
      renderDownloadPage();

      expect(screen.queryByText(/waiting on PR review/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/version alignment/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/desktop:release-status/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Copy audit/i })).not.toBeInTheDocument();
    });
  });

  describe('once a release is published', () => {
    beforeEach(publishRelease);

    it('links the Apple Silicon file with its real size from the hero', () => {
      renderDownloadPage();

      const appleSilicon = screen.getByTestId('gateway-hero-cta');
      expect(appleSilicon).toHaveAttribute(
        'href',
        `https://github.com/wlsdks/ontology-atlas/releases/download/v${RELEASE_VERSION}/ontology-atlas_${RELEASE_VERSION}_aarch64.dmg`,
      );
      expect(appleSilicon).toHaveTextContent(/Download for Apple Silicon/i);
      // 13,002,342 B in decimal MB, as Finder reports.
      expect(appleSilicon).toHaveTextContent(/13\.0 MB/);
      expect(filledIds()).toEqual(['gateway-hero-cta', 'gateway-closing-cta']);
    });

    it('ends with the same download link as the hero, before the footer', () => {
      renderDownloadPage();

      const closing = screen.getByTestId('gateway-closing');
      const link = within(closing).getByTestId('gateway-closing-cta');
      expect(link).toHaveAttribute('href', screen.getByTestId('gateway-hero-cta').getAttribute('href'));
      expect(
        closing.compareDocumentPosition(screen.getByTestId('download-bottom-band')) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it('hero bar holds the Mac control, the Windows file and all files; the sample map closes the play strip', () => {
      publishWindowsRelease();
      renderDownloadPage();

      const primary = screen.getByTestId('gateway-hero-cta');
      expect(primary).toHaveAttribute('href', expect.stringMatching(/_aarch64\.dmg$/));
      expect(primary.className).toMatch(/--color-indigo-brand/);

      expect(screen.queryByTestId('gateway-hero-demo-link')).toBeNull();
      expect(screen.queryByTestId('gateway-hero-alt-row')).toBeNull();

      const windows = screen.getByTestId('gateway-hero-windows');
      expect(windows).toHaveAttribute(
        'href',
        expect.stringMatching(/_windows_x64-setup\.exe$/),
      );
      expect(windows).toHaveTextContent(/unsigned/i);

      const web = screen.getByTestId('gateway-hero-web-cta');
      expect(web).toHaveAttribute('href', '/sample/');
      expect(web).toHaveTextContent(/see a sample map/i);
      expect(filledIds()).toEqual(['gateway-hero-cta', 'gateway-closing-cta']);

      const bar = screen.getByTestId('gateway-hero-bar');
      for (const link of [primary, windows, screen.getByTestId('gateway-hero-all-files')]) expect(bar).toContainElement(link);
      expect(bar).not.toContainElement(web);
      expect(screen.getByTestId('gateway-hero-window')).toContainElement(web);

      for (const secondary of [windows, web]) {
        expect(secondary.className).not.toMatch(/--color-indigo-brand/);
      }
    });

    it('promotes the Windows installer for a Windows visitor, unsigned fact in the trust slot', () => {
      publishWindowsRelease();
      Object.defineProperty(navigator, 'userAgent', {
        value:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        configurable: true,
      });
      try {
        renderDownloadPage();

        const primary = screen.getByTestId('gateway-hero-cta');
        expect(primary).toHaveAttribute(
          'href',
          expect.stringMatching(/_windows_x64-setup\.exe$/),
        );
        expect(primary).toHaveTextContent(/21\.5 MB/);
        expect(screen.getAllByText(/Unsigned beta: SmartScreen/i)).toHaveLength(1);
        expect(screen.getByTestId('gateway-hero-trust')).toHaveTextContent(enMessages.download.trustLineWindows);

        const mac = screen.getByTestId('gateway-hero-mac');
        expect(mac.className).not.toMatch(/--color-indigo-brand/);
        expect(mac).toHaveAttribute(
          'href',
          expect.stringMatching(/_aarch64\.dmg$/),
        );
        expect(screen.queryByTestId('gateway-hero-windows')).not.toBeInTheDocument();
      } finally {
        // Removing the instance property restores the prototype getter.
        delete (navigator as { userAgent?: string }).userAgent;
      }
    });

    it('keeps the mac winner for a Windows visitor while the Windows build is unpublished', () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        configurable: true,
      });
      try {
        renderDownloadPage();

        expect(screen.getByTestId('gateway-hero-cta')).toHaveTextContent(/Download for Apple Silicon/i);
        expect(screen.queryByTestId('gateway-hero-windows')).not.toBeInTheDocument();
        expect(screen.getByTestId('gateway-hero-web-cta')).toHaveAttribute('href', '/sample/');
      } finally {
        delete (navigator as { userAgent?: string }).userAgent;
      }
    });

    it('offers a phone the browser map and the source, with nothing to install and no file facts', () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
        configurable: true,
      });
      try {
        renderDownloadPage();

        for (const scope of ['hero', 'closing'] as const) {
          expect(screen.getByTestId(`gateway-${scope}-github`)).toHaveAttribute('href', GITHUB_REPO_URL);
        }
        expect(screen.queryByText('DMG')).not.toBeInTheDocument();

        expect(screen.getByTestId('gateway-hero-cta')).toHaveAttribute('href', '/sample/');
        expect(screen.getByTestId('gateway-hero-trust')).toHaveTextContent(enMessages.download.trustLineHandheld);
        expect(screen.queryByText(/Checked by Apple/i)).not.toBeInTheDocument();
      } finally {
        delete (navigator as { userAgent?: string }).userAgent;
      }
    });
  });


  /* The bar is the only slot left for the signing fact, so this is its last line of defence. */
  it('states the signing status that is true today, once, in the hero window\'s bar', () => {
    publishRelease();
    renderDownloadPage();

    expect(within(screen.getByTestId('gateway-hero-bar')).getAllByText(/Checked by Apple/i)).toHaveLength(1);
    expect(screen.getAllByText(/Checked by Apple/i)).toHaveLength(1);
    expect(screen.queryByTestId('gateway-closing-trust')).toBeNull();

    expect(screen.queryByText(/Not signed yet/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Open Anyway/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/certificate pending/i)).not.toBeInTheDocument();
  });

  it('marks the Windows file unsigned wherever it is offered', () => {
    publishRelease();
    publishWindowsRelease();
    renderDownloadPage();

    for (const scope of ['hero', 'closing'] as const) {
      expect(screen.getByTestId(`gateway-${scope}-windows`)).toHaveTextContent(enMessages.download.windowsUnsignedShort);
    }
  });

  it('leaves versions and checksums to /download', () => {
    publishRelease();
    renderDownloadPage();

    expect(screen.getByRole('main')).not.toHaveTextContent(/SHA-256|aaaaaaaa/);
    expect(screen.getByTestId('gateway-hero-all-files')).toHaveAttribute('href', '/download/');
  });

  it('ends on a colophon of reading links, license, stack and trademarks, with no pause control', () => {
    renderDownloadPage();

    const footer = screen.getByTestId('download-bottom-band').querySelector('footer')!;
    expect(footer).toHaveTextContent(enMessages.footer.license);
    expect(footer).toHaveTextContent(enMessages.footer.stack);
    expect(footer).toHaveTextContent(enMessages.footer.trademarks);
    expect(screen.queryByTestId('gateway-footer-motion-toggle')).toBeNull();
  });

  it('keeps the claims a cut must not take: what leaves the computer, the declared line, the path and undo', () => {
    renderDownloadPage();

    const { loop, leaves } = enMessages.download;
    const main = screen.getByRole('main');
    for (const row of Object.values(leaves.rows)) {
      expect(main).toHaveTextContent(row.what);
      expect(main).toHaveTextContent(row.where);
    }
    expect(main).toHaveTextContent(loop.rows.marks.body);
    expect(main).toHaveTextContent(loop.rows.write.body);
    expect(loop.rows.marks.body).toMatch(/declared relationship/);
    expect(loop.rows.write.body).toMatch(/full path/);
    expect(loop.rows.write.body).toMatch(/Undo/);
    expect(screen.getAllByText(/no backend of its own/i)).toHaveLength(1);
    expect(screen.getByTestId('gateway-leaves-guide')).toHaveTextContent('Data, privacy and safety');
  });

  it('never says a mark follows an agent run, in any language', () => {
    /** A sentence that names a mark and a run together; Japanese and Chinese end sentences with 。 */
    const MARK_AND_RUN = {
      en: [/\bmark/i, /\brun\b/i],
      ko: [/표시/, /실행/],
      ja: [/印/, /実行/],
      zh: [/标出/, /运行/],
    } as const;
    const strings = (value: unknown): string[] =>
      typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];
    for (const [locale, catalogue] of Object.entries(DOWNLOAD_CATALOGUES)) {
      const [mark, run] = MARK_AND_RUN[locale as keyof typeof MARK_AND_RUN];
      const sentences = strings(catalogue).flatMap((text) => text.split(/(?<=[.!?。])\s*/));
      expect(sentences.filter((sentence) => mark.test(sentence) && run.test(sentence)), locale).toEqual([]);
    }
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

  it('speaks in one visual language: no game, mascot, canvas, film, FAQ, pause toggle or doors', () => {
    renderDownloadPage();

    const main = screen.getByRole('main');
    expect(main.querySelector('canvas, video, [data-testid="gateway-build-section"], [data-testid="gateway-doors"]')).toBeNull();
    expect(main.querySelector('img[src^="/brand/mascot-"]')).toBeNull();
    expect(main.querySelector('[data-testid="gateway-faq-section"]')).toBeNull();
    expect(screen.queryByRole('button', { name: /pause/i })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pet Moru' })).toBeNull();
  });

  it('walks headline → the download → the window → the loop → the organization row → what leaves → the closing → colophon', () => {
    publishRelease();
    renderDownloadPage();

    const order = [
      screen.getByRole('heading', { level: 1 }),
      screen.getByTestId('gateway-hero-cta'),
      screen.getByTestId('gateway-hero-window'),
      screen.getByTestId('gateway-loop'),
      screen.getByTestId('gateway-organization'),
      screen.getByTestId('gateway-leaves'),
      screen.getByTestId('gateway-closing'),
      screen.getByTestId('download-bottom-band'),
    ];
    for (let index = 1; index < order.length; index += 1) {
      expect(order[index - 1]!.compareDocumentPosition(order[index]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.id)).toEqual([
      'gateway-loop-title',
      'gateway-organization-title',
      'gateway-leaves-title',
      'gateway-closing-title',
    ]);
  });

  it('puts the download under the headline, then one real window, captioned, its picture named by its alt', () => {
    renderDownloadPage();

    const { hero } = enMessages.download;
    expect(screen.getByRole('heading', { level: 1 })).toHaveAccessibleName(`${hero.titleLine1} ${hero.titleLine2}`);
    const window = screen.getByTestId('gateway-hero-window');
    expect(screen.getByTestId('gateway-hero-picture-window')).toHaveAttribute('src', '/gateway/hero-window.en.webp');
    expect(screen.getByTestId('gateway-hero-picture-window')).toHaveAccessibleName(hero.window.alt);
    expect(screen.getByTestId('gateway-hero-picture-narrow')).toHaveAttribute('src', '/gateway/hero-window-narrow.en.webp');
    expect(screen.getByTestId('gateway-hero-picture-narrow')).toHaveAccessibleName(hero.window.narrowAlt);
    expect(screen.getByTestId('gateway-hero-lead')).toHaveTextContent(hero.lead);
    expect(window.querySelector(':scope > figcaption')).toHaveTextContent(hero.window.caption);
    const bar = screen.getByTestId('gateway-hero-bar');
    expect(within(bar).getByTestId('gateway-hero-cta')).toBeInTheDocument();
    expect(within(bar).getByTestId('gateway-hero-trust')).toBeInTheDocument();
    expect(within(bar).getByTestId('gateway-hero-all-files')).toBeInTheDocument();
  });

  it('names the organization folder in one row with its picture and caption', () => {
    renderDownloadPage();

    const { fde } = enMessages.download.doors;
    const row = screen.getByRole('region', { name: fde.title });
    expect(row).toHaveTextContent(fde.body);
    expect(within(row).getByRole('img')).toHaveAccessibleName(fde.alt);
    expect(within(row).getByRole('img')).toHaveAttribute('src', '/gateway/organization-map.en.webp');
    expect(row).toHaveTextContent(fde.caption);
    expect(within(row).getByTestId('gateway-organization-figure')).toHaveAccessibleDescription(fde.caption);
  });

  describe('the page chrome', () => {
    it('keeps compass identity in chrome', () => {
      mocks.pathname = '/download';
      renderDownloadPage();

      expect(screen.getByTestId('gateway-brand-mark')).toHaveAttribute('src', '/brand/atlas-symbol.png');
    });

    it('names the page in the breadcrumb at /download', () => {
      mocks.pathname = '/download';
      renderDownloadPage();
      expect(screen.getByTestId('download-gnb')).toHaveTextContent(/다운로드|Download/);
    });
  });
});
