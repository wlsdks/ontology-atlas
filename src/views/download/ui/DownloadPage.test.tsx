import { fireEvent, render, screen, within } from '@testing-library/react';
import { createTranslator, IntlProvider } from 'use-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import enMessages from '../../../../messages/en.json';
import enDownload from '../../../../messages/en/download.json';
import jaDownload from '../../../../messages/ja/download.json';
import koDownload from '../../../../messages/ko/download.json';
import zhDownload from '../../../../messages/zh/download.json';
import { GITHUB_REPO_URL, MAKER_LINKEDIN_URL } from '@/shared/config/site/social-links';
import { DEMO_CLIPS } from '../model/demo-clips';
import { FAQ_KEYS } from '../model/faq';
import { linuxArgument } from '../model/linux-argument';
import { LINUX_SHIPPED } from '@/shared/config/site/release-platforms.generated';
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

    it('hero holds exactly the Mac control, the Windows file, and the playground — one filled winner', () => {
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

      const row = primary.parentElement!;
      expect(row.querySelectorAll(':scope > a')).toHaveLength(3);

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
        expect(screen.getAllByText(/Unsigned beta: SmartScreen/i)).toHaveLength(2);
        expect(screen.getByTestId('gateway-closing-trust')).toHaveTextContent(
          enMessages.download.trustLineWindows,
        );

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
        expect(screen.getByTestId('gateway-closing-trust')).toHaveTextContent(enMessages.download.trustLineHandheld);
        expect(screen.queryByText(/Checked by Apple/i)).not.toBeInTheDocument();
      } finally {
        delete (navigator as { userAgent?: string }).userAgent;
      }
    });
  });


  /* The only slots left for the signing fact, so this is its last line of defence. */
  it('states the signing status that is true today, once in the hero and once in the closing', () => {
    publishRelease();
    renderDownloadPage();

    expect(within(screen.getByTestId('gateway-hero')).getAllByText(/Checked by Apple/i)).toHaveLength(1);
    expect(screen.getAllByText(/Checked by Apple/i)).toHaveLength(2);

    expect(screen.queryByText(/Not signed yet/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Open Anyway/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/certificate pending/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Release gate requires/i)).not.toBeInTheDocument();
  });

  it('leaves versions, checksums, other computers, the Harness film and the contribution drawing off the page', () => {
    publishRelease();
    renderDownloadPage();

    for (const id of ['gateway-facts', 'gateway-closing-facts', 'gateway-other-computers', 'gateway-harness', 'gateway-source-graph']) {
      expect(screen.queryByTestId(id), id).not.toBeInTheDocument();
    }
    expect(screen.getByRole('main')).not.toHaveTextContent(/SHA-256|aaaaaaaa/);
  });

  it('ends on the screens and a colophon of reading links, license, stack and trademarks', () => {
    publishRelease();
    renderDownloadPage();

    for (const id of ['gateway-evidence-section', 'gateway-agents-section', 'download-closing-band']) {
      expect(screen.queryByTestId(id)).not.toBeInTheDocument();
    }
    expect(document.querySelector('[data-gateway-stage]')).toBeNull();
    const footer = screen.getByTestId('download-bottom-band').querySelector('footer')!;
    expect(footer).not.toHaveTextContent(/only after clearing|Defender scan/i);
    expect(footer).toHaveTextContent(enMessages.footer.license);
    expect(footer).toHaveTextContent(enMessages.footer.stack);
    expect(footer).toHaveTextContent(enMessages.footer.trademarks);
  });

  // Scoped to Atlas: the updater and a connected agent do use the network.
  it('keeps no sign-up in the hero and the no-backend fact in its network line and one FAQ answer', () => {
    publishRelease();
    renderDownloadPage();

    const { hero, faq } = enMessages.download;
    expect(within(screen.getByTestId('gateway-hero')).getAllByText(/No sign-up/i)).toHaveLength(1);
    expect(within(screen.getByTestId('gateway-hero')).getAllByText(hero.network)).toHaveLength(1);
    expect(screen.getAllByText(hero.network)).toHaveLength(1);
    // The FAQ sets the answer's first sentence apart, so the row is read whole.
    const privacy = screen.getAllByTestId('gateway-faq-row').find((row) => row.dataset.faqKey === 'privacy')!;
    expect(privacy.querySelector('p')).toHaveTextContent(faq.items.privacy.a);
    expect(screen.getAllByText(/no backend of its own/i)).toHaveLength(1);
    expect(screen.queryByText(/nothing sent to a server/i)).not.toBeInTheDocument();
    // Chromium on the web does open a folder.
    expect(
      screen.queryByText(/never opens or edits your folders/i),
    ).not.toBeInTheDocument();
  });

  it('keeps the claims a cut must not take: path before writing, undo, no runtime proof, the update check', () => {
    renderDownloadPage();

    const { start, faq } = enMessages.download;
    const main = screen.getByRole('main');
    for (const claim of [start.step1.body, start.step2.body, faq.items.difference.a, faq.items.privacy.updates]) {
      expect(main).toHaveTextContent(claim);
    }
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

  it('puts the maker contact in the closing, a profile link of the person behind the page', () => {
    renderDownloadPage();

    const link = within(screen.getByTestId('gateway-closing')).getByTestId('gateway-closing-contact-link');
    expect(link).toHaveAttribute('href', MAKER_LINKEDIN_URL);
    expect(link.getAttribute('rel')?.split(' ')).toEqual(expect.arrayContaining(['me', 'noreferrer']));
    expect(link).toHaveTextContent(enMessages.footer.contact.link);
    expect(screen.getByTestId('download-bottom-band')).not.toHaveTextContent(enMessages.footer.contact.lead);
  });

  it('shows every FAQ answer whole, in the words the FAQPage markup quotes', () => {
    renderDownloadPage();

    const rows = within(screen.getByTestId('gateway-faq-section')).getAllByRole('listitem');
    expect(rows).toHaveLength(FAQ_KEYS.length);
    const t = createTranslator({ locale: 'en', messages: enMessages, namespace: 'download.faq.items' });
    rows.forEach((row, index) => {
      const key = FAQ_KEYS[index];
      expect(within(row).getByRole('heading', { level: 3 })).toHaveTextContent(t(`${key}.q`));
      expect(row.querySelector('p')!.textContent).toBe(t(`${key}.a`, { linux: linuxArgument(LINUX_SHIPPED) }));
    });
    const privacyRow = rows[FAQ_KEYS.indexOf('privacy')];
    expect(privacyRow).toHaveTextContent(enMessages.download.faq.items.privacy.updates);
  });

  it.each([
    ['a Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15'],
    ['Windows', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36'],
    ['Linux', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36'],
    ['a phone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'],
  ])('names the update check under the lead for %s', (_visitor, userAgent) => {
    publishRelease();
    Object.defineProperty(navigator, 'userAgent', { value: userAgent, configurable: true });
    renderDownloadPage();

    expect(within(screen.getByTestId('gateway-hero')).getByTestId('gateway-hero-network')).toHaveTextContent(
      enMessages.download.hero.network,
    );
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

  it('keeps the hosted page focused on app releases instead of browser vault work', () => {
    renderDownloadPage();

    expect(screen.queryByRole('link', { name: /Open my markdown folder/i })).not.toBeInTheDocument();
  });

  it('does not stack a second landing page under the hero', () => {
    renderDownloadPage();

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.queryByText(/Until we all finally/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Write a markdown file per piece/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/One folder, three views/i)).not.toBeInTheDocument();
  });

  it('walks decision → the two sections → app window → the build → screens → the steps → the source → colophon', () => {
    publishRelease();
    renderDownloadPage();

    const heading = screen.getByRole('heading', { level: 1 });
    const primaryCta = screen.getByTestId('gateway-hero-cta');
    const doors = screen.getByTestId('gateway-doors');
    const build = screen.getByTestId('gateway-build-section');
    const steps = screen.getByTestId('gateway-start-steps');
    const source = screen.getByTestId('gateway-source-section');
    const demo = screen.getByTestId('demo-stage');
    const library = screen.getByTestId('gateway-library-capture');
    const colophon = screen.getByTestId('download-bottom-band');

    for (const [earlier, later] of [
      [heading, primaryCta],
      [primaryCta, doors],
      [doors, demo],
      [demo, build],
      [build, library],
      [library, steps],
      [steps, source],
      [source, colophon],
    ] as const) {
      expect(
        earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it('shows the folder’s other screens on one stage, in the rail’s order, opening on Merged, swapped in place', () => {
    renderDownloadPage();

    const { navRail } = enMessages;
    const stage = screen.getByTestId('gateway-screens-stage');
    const tabs = screen.getAllByRole('tab').filter((tab) => stage.contains(tab));
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      navRail.architecture,
      navRail.library,
      navRail.automations,
      navRail.projects,
      navRail.changes,
      navRail.git,
    ]);

    for (const tab of tabs) {
      expect(document.getElementById(tab.getAttribute('aria-controls')!)).not.toBeNull();
    }

    const changes = screen.getByTestId('gateway-changes-section');
    expect(changes).toHaveAttribute('data-state', 'active');
    expect(changes.querySelector('img')?.getAttribute('src')).toMatch(/\/gateway\/changes\.en\.webp$/);
    const door = (id: string) => screen.getByTestId(`gateway-${id}-door`);
    expect(door('changes').parentElement).toHaveAttribute('data-state', 'active');

    fireEvent.click(screen.getByTestId('gateway-screens-tab-git'));
    const git = screen.getByTestId('gateway-git-section');
    expect(git).toHaveAttribute('data-state', 'active');
    expect(door('git')).toHaveAttribute('href', '/git/');
    expect(door('git')).toHaveTextContent('Open Git');
    expect(door('git').parentElement).toHaveAttribute('data-state', 'active');
    expect(changes).toHaveAttribute('data-state', 'leaving');

    fireEvent.keyDown(screen.getByTestId('gateway-screens-tab-git'), { key: 'Home' });
    const harness = screen.getByTestId('gateway-architecture-section');
    expect(harness).toHaveAttribute('data-state', 'active');
    expect(harness.querySelector('img')?.getAttribute('src')).toMatch(/\/gateway\/harness\.en\.webp$/);
  });

  it('renders the catalogue headline, lead and network line in their semantic slots', () => {
    renderDownloadPage();

    const heading = screen.getByRole('heading', { level: 1 });
    const { titleLine1, titleLine2, lead, network } = enMessages.download.hero;

    expect(heading).toHaveAccessibleName(`${titleLine1} ${titleLine2}`);
    expect(screen.getByText(lead).tagName).toBe('P');
    const networkLine = screen.getByTestId('gateway-hero-network');
    expect(networkLine).toHaveTextContent(network);
    expect(screen.getByText(lead).compareDocumentPosition(networkLine) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('stacks Codebase then the organization folder, each a section named by its title, with a picture and a caption', () => {
    renderDownloadPage();

    const { doors } = enMessages.download;
    const sections = [screen.getByTestId('gateway-door-code'), screen.getByTestId('gateway-door-fde')];
    expect(sections[0]!.compareDocumentPosition(sections[1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('region', { name: doors.code.title })).toBe(sections[0]);
    expect(screen.getByRole('region', { name: doors.fde.title })).toBe(sections[1]);
    for (const [section, door] of [[sections[0]!, doors.code], [sections[1]!, doors.fde]] as const) {
      expect(within(section).getByRole('img')).toHaveAccessibleName(door.alt);
      expect(section.querySelector('figcaption')).toHaveTextContent(door.caption);
      expect(section).toHaveTextContent(door.body);
      expect(within(section).queryAllByRole('listitem')).toEqual([]);
    }
    expect(within(sections[0]!).getByRole('img').getAttribute('src')).toBe('/gateway/map.en.webp');
    expect(within(sections[1]!).getByRole('img').getAttribute('src')).toBe('/gateway/organization-map.en.webp');
  });

  /** Checks only the seconds, never the human-written sentence (`.claude/rules/documentation.md`). */
  it('states the attached clip at the registry length', () => {
    renderDownloadPage();

    const note = screen.getByTestId('demo-provisional-note');
    expect(note).toHaveTextContent(new RegExp(`${DEMO_CLIPS[0].seconds}s`, 'i'));
  });

  describe('the page chrome', () => {
    it('keeps compass identity in chrome and one Moru to play with, beside the build section', () => {
      mocks.pathname = '/download';
      renderDownloadPage();

      expect(screen.getByTestId('gateway-brand-mark')).toHaveAttribute(
        'src',
        '/brand/atlas-symbol.png',
      );
      const build = screen.getByTestId('gateway-build-section');
      const companion = within(build).getByRole('button', { name: 'Pet Moru' });
      // The way into Moru's game sits beside the build section; the closing's Moru is a picture with no button.
      expect(within(build).getByTestId('gateway-moru-play')).toHaveAttribute('aria-haspopup', 'dialog');
      expect(within(screen.getByTestId('gateway-hero')).queryByRole('button', { name: 'Pet Moru' })).toBeNull();
      expect(within(screen.getByTestId('gateway-closing')).queryAllByRole('button')).toEqual([]);
      fireEvent.contextMenu(companion);
      fireEvent.click(screen.getByRole('menuitem', { name: 'Pause Moru animation' }));
      expect(companion).toHaveAttribute('data-moru-paused', 'true');
    });

    it('names the page in the breadcrumb at /download', () => {
      mocks.pathname = '/download';
      renderDownloadPage();
      expect(screen.getByTestId('download-gnb')).toHaveTextContent(/다운로드|Download/);
    });
  });
});
