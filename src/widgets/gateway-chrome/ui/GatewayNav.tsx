import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';
import { appLocaleOf, type AppLocale } from '@/i18n/locales';
import { Link } from '@/shared/ui/routing/link';
import { addressOfText } from '@/shared/lib/navigation/app-address';
import { lastAppScreen } from '@/shared/lib/navigation/last-app-screen';
import { useCommittedAddress } from '@/shared/lib/navigation/use-committed-address';
import { LocaleSwitch } from '@/features/locale-switch';
import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { stripLocalePrefix } from '@/shared/lib/navigation/nav-destination';
import { GITHUB_REPO_URL, MAKER_LINKEDIN_URL, xProfileUrl } from '@/shared/config/site/social-links';
import { GithubMark, LinkedInMark, XMark } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { AtlasSymbol } from '@/shared/ui/marks/brand-mark';
import { isDesktopShell } from '@/shared/lib/desktop-shell/desktop-shell';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { PhoneMenu } from './PhoneMenu';

type SitePage = 'overview' | 'download' | 'changelog' | 'guide';

const SITE_PAGES: readonly { page: SitePage; to: '/$locale/overview/' | '/$locale/download/' | '/$locale/changelog/' | '/$locale/guide/' }[] = [
  { page: 'overview', to: '/$locale/overview/' },
  { page: 'download', to: '/$locale/download/' },
  { page: 'changelog', to: '/$locale/changelog/' },
  { page: 'guide', to: '/$locale/guide/' },
];

/** The page an address belongs to, from its first segment; the 404 belongs to none. */
function sitePageOf(path: string): SitePage | null {
  return SITE_PAGES.find(({ page }) => path === `/${page}` || path.startsWith(`/${page}/`))?.page ?? null;
}

/**
 * Top chrome for the website's pages and for `/guide` and `/changelog` in the installed app. On the
 * website it holds the four site tabs; the app offers no download of itself, so there only Guide and
 * Changelog show, beside a labelled way back to the screen the reader left. These pages draw no rail and no title bar,
 * so in the app the bar also moves the window. Below `md` the website keeps one row, whose button opens the tabs, the
 * languages and the profiles (`PhoneMenu`); in the app the two tabs take a second row of their own.
 * `overPicture` gives it no ground of its own, for a page that draws its first picture up under it: it keeps its place and scrolls away,
 * and on a phone it stays, and what passes under it is gone before it reaches the mark.
 * `phoneAction` is the one thing a page keeps in reach there, beside the menu.
 */
export function GatewayNav({ overPicture = false, phoneAction }: { overPicture?: boolean; phoneAction?: ReactNode }) {
  const tNav = useTranslations('gatewayNav');
  const tTabs = useTranslations('download.tabs');
  const { pathname } = useCommittedAddress();
  const path = stripLocalePrefix(pathname);
  // Named, not inherited: the chrome also stands on the not-found page, outside any language's routes.
  const params = { locale: appLocaleOf(useLocale()) };
  const current = sitePageOf(path);
  const inApp = isDesktopShell();
  const pages = inApp ? SITE_PAGES.filter(({ page }) => page === 'guide' || page === 'changelog') : SITE_PAGES;
  const labelOf = (page: SitePage) => (page === 'guide' || page === 'changelog' ? tNav(page) : tTabs(page));

  const tabs = (row: 'bar' | 'own') => (
    <SiteTabs
      row={row}
      label={tTabs('label')}
      items={pages.map(({ page, to }) => ({ page, to, label: labelOf(page) }))}
      current={current}
      params={params}
    />
  );

  const xHref = xProfileUrl();

  return (
    <nav
      data-testid="download-gnb"
      data-tauri-drag-region={inApp ? 'deep' : undefined}
      className={cn(
        PAGE_GUTTER,
        'top-0 z-30 w-full shrink-0',
        'border-b',
        overPicture ? 'relative border-transparent max-md:sticky max-md:bg-[color:var(--color-canvas)] max-md:after:absolute max-md:after:inset-x-0 max-md:after:top-full max-md:after:-z-10 max-md:after:h-3 max-md:after:bg-[linear-gradient(var(--color-canvas),transparent)]' : 'sticky border-[color:var(--color-divider)] bg-[color:var(--color-canvas)]',
        // The macOS window buttons end 69px into the window's smallest width.
        inApp && 'md:pl-[max(var(--gateway-origin),6rem)]',
      )}
    >
      {/*
       * Three columns from `md`, so the tabs sit on the page's centre whatever the two sides hold. Under
       * 52rem equal sides are wider than the bar in English, so the tabs centre in what the sides leave.
       * No `flex-wrap`: the brand name collapses instead, while the mark and language switch survive.
       */}
      <div
        className={cn(
          PAGE_COLUMN,
          'flex min-h-14 items-center gap-3 md:max-[52rem]:gap-x-1 md:grid md:min-h-16 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:max-[52rem]:grid-cols-[auto_minmax(0,1fr)_auto]',
        )}
      >
        {inApp ? (
          <Link
            {...addressOfText(lastAppScreen(pathname))}
            params={params}
            data-testid="gateway-back-to-app"
            className={controlClass({ hoverInk: 'strong', shape: 'link', className: 'touch-hit-expand w-fit gap-1.5 whitespace-nowrap text-body leading-body text-[color:var(--color-text-primary)]' })}
          >
            <ArrowLeft size={ICON_SIZE.sm} aria-hidden />
            {tNav('backToApp')}
          </Link>
        ) : (
        <Link
          // The website's home is the overview; `/` there only redirects to it.
          to="/$locale/overview/"
          params={params}
          className={controlClass({ hoverInk: 'strong', shape: "link", className: "touch-hit-expand w-fit gap-2" })}
        >
          <AtlasSymbol
            size={32}
            alt=""
            aria-hidden="true"
            loading="eager"
            data-testid="gateway-brand-mark"
            className="size-8 shrink-0"
          />
          <span
            className={cn(
              'whitespace-nowrap md:max-lg:sr-only text-body leading-body font-[var(--font-weight-signature)] text-[color:var(--color-text-secondary)]',
              phoneAction && 'max-[23.25rem]:sr-only',
            )}
          >
            Ontology Atlas
          </span>
        </Link>
        )}

        <div className="hidden h-full justify-center md:flex">{tabs('bar')}</div>

        {/*
         * The right edge mirrors the origin (`vw - origin`) so the bar shares the band's frame; the
         * gate measures it through this testid.
         */}
        <span
          data-testid="download-gnb-actions"
          className={cn('ml-auto flex shrink-0 items-center gap-3 max-md:gap-2 md:justify-self-end', !inApp && 'max-md:hidden')}
        >
          <span className="flex items-center gap-1 pointer-coarse:gap-3">
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noreferrer noopener"
            data-testid="gateway-github-link"
            aria-label={tNav('githubLabel')}
            className={GATEWAY_ICON_LINK}
          >
            <GithubMark size={15} aria-hidden />
          </a>

          {/*
           * X has a position but no destination yet (`X_HANDLE` is empty), so it is disabled with a
           * title instead of a dead link.
           */}
          {xHref ? (
            <a
              href={xHref}
              target="_blank"
              rel="noreferrer noopener"
              data-testid="gateway-x-link"
              aria-label={tNav('xLabel')}
              className={cn(GATEWAY_ICON_LINK, WIDE_ENOUGH_FOR_ALL)}
            >
              <XMark size={14} aria-hidden />
            </a>
          ) : (
            /*
             * Disabled speaks through shape, not opacity: dimming dropped below the 3:1 non-text
             * contrast floor.
             */
            <span
              data-testid="gateway-x-placeholder"
              aria-disabled="true"
              title={tNav('xPending')}
              className="inline-flex size-8 cursor-not-allowed items-center justify-center rounded-chip text-[color:var(--color-text-quaternary)]"
            >
              <XMark size={15} aria-hidden />
              <span className="sr-only">{tNav('xPending')}</span>
            </span>
          )}

          <a
            href={MAKER_LINKEDIN_URL}
            target="_blank"
            rel="noreferrer noopener me"
            data-testid="gateway-linkedin-link"
            aria-label={tNav('linkedinLabel')}
            title={tNav('linkedinLabel')}
            className={cn(GATEWAY_ICON_LINK, WIDE_ENOUGH_FOR_ALL)}
          >
            <LinkedInMark size={14} aria-hidden />
          </a>
          </span>

          {/* No route to the map here: the page's try-in-browser link is the single route. */}
          <LocaleSwitch />
        </span>
        {inApp ? null : (
          <div className="ml-auto flex shrink-0 items-center gap-3 md:hidden">
            {phoneAction}
            <PhoneMenu pages={pages.map(({ page, to }) => ({ page, to, label: labelOf(page) }))} current={current} params={params} />
          </div>
        )}
      </div>
      {inApp ? <div className="border-t border-[color:var(--color-divider)] md:hidden">{tabs('own')}</div> : null}
    </nav>
  );
}

/**
 * The site's pages as links, the current one underlined. The underline is named for the view
 * transition (`app/styles/site.css`), so between two pages it travels instead of blinking.
 */
function SiteTabs({
  row,
  label,
  items,
  current,
  params,
}: {
  row: 'bar' | 'own';
  label: string;
  items: readonly { page: SitePage; to: (typeof SITE_PAGES)[number]['to']; label: string }[];
  current: SitePage | null;
  params: { locale: AppLocale };
}) {
  return (
    <ul data-testid={`site-tabs-${row}`} aria-label={label} className={cn('flex items-stretch', row === 'own' ? 'w-full' : 'h-full gap-1')}>
      {items.map((item) => {
        const active = item.page === current;
        return (
          <li key={item.page} className={cn('flex', row === 'own' && 'flex-[1_1_auto] justify-center')}>
            <Link
              to={item.to}
              params={params}
              // One test id per row: both rows are in the document, one hidden by width.
              data-testid={row === 'bar' ? `gateway-nav-${item.page}` : `gateway-tab-${item.page}`}
              aria-current={active ? 'page' : undefined}
              className={controlClass({
                shape: 'link',
                tone: active ? 'strong' : 'secondary',
                hoverInk: 'strong',
                className: cn(
                  'relative min-h-11 items-center whitespace-nowrap px-1.5 text-body leading-body md:px-3',
                  active && 'font-[var(--font-weight-emphasis)]',
                ),
              })}
            >
              {item.label}
              {active ? (
                <span
                  aria-hidden
                  data-site-tab-indicator
                  className="absolute inset-x-1.5 bottom-0 h-0.5 rounded-micro bg-[color:var(--color-text-primary)] md:inset-x-3"
                />
              ) : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The bar does not wrap: from `md` to 68rem the tabs share its row, and a phone under 380px holds the mark,
 * GitHub and the languages only, so the two profile links give way there instead of widening the page.
 */
const WIDE_ENOUGH_FOR_ALL = 'max-[23.75rem]:hidden md:max-[68rem]:hidden';

/** The social links, at the locale switch's size (`design.md`: affordance is relative to neighbours). */
const GATEWAY_ICON_LINK = controlClass({
  shape: 'icon',
  size: 'lg',
  tone: 'muted',
  hoverInk: 'strong',
  hoverSurface: 'lift',
});
