import { useEffect } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { ArrowLeft, Map as MapIcon, Search } from 'lucide-react';
import { Link } from '@/shared/ui/routing/link';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { useCommittedAddress } from '@/shared/lib/navigation/use-committed-address';
import { appLocaleOf } from '@/i18n/locales';
import { isTauriVaultRuntime } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { requestSearchOpen } from '@/shared/lib/keyboard/surface-requests';
import { GatewayNav } from '@/widgets/gateway-chrome';
import { controlClass } from '@/shared/ui/control-class';
import { Button, buttonVariants } from '@/shared/ui/controls/button';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { cn } from '@/shared/lib/cn';
import { BrandPortrait } from '@/shared/ui/marks/moru/brand-portrait';
import { TerminalState, TerminalStatePending } from './TerminalState';
import {
  StandaloneLocaleProvider,
  useClientAnswered,
  useIsDesktopShell,
} from './standalone-locale';
import type { StandaloneMessages } from '@/i18n/standalone-messages';

export function NotFoundScreen({
  standaloneMessages,
}: {
  standaloneMessages?: StandaloneMessages;
}) {
  return standaloneMessages ? (
    <StandaloneLocaleProvider messages={standaloneMessages}>
      <NotFoundBody />
    </StandaloneLocaleProvider>
  ) : (
    <NotFoundBody />
  );
}

function NotFoundBody() {
  const navigate = useNavigate();
  const router = useRouter();
  // Named, not inherited: this page also answers an address outside any language's routes.
  const params = { locale: appLocaleOf(useLocale()) };
  // A public page is its own prerendered document, so in a plain browser the move is a page load.
  const goHome = () => void navigate({ to: '/$locale/', params, reloadDocument: !isTauriVaultRuntime() });
  const t = useTranslations('notFound');
  const desktop = useIsDesktopShell();
  const answered = useClientAnswered();

  // Hides the mobile tab bar, or "where to go" splits across two places (rule in `app/styles/shell.css`).
  useEffect(() => {
    document.body.setAttribute('data-no-tabbar', 'true');
    return () => {
      document.body.removeAttribute('data-no-tabbar');
    };
  }, []);

  const { pathname } = useCommittedAddress();
  // Here when the shell carries the search; otherwise on the map, which opens it on arrival.
  const openSearch = () => {
    if (requestSearchOpen()) return;
    try {
      window.sessionStorage.setItem('demo:open-search', '1');
    } catch {
    }
    void navigate({ to: '/$locale/topology/', params });
  };

  const goBack = () => {
    if (window.history.length > 1) router.history.back();
    else goHome();
  };

  const previous = (
    <Button type="button" variant={desktop ? 'ghost' : 'outline'} onClick={goBack}>
      <ArrowLeft size={ICON_SIZE.md} aria-hidden />
      {t('previous')}
    </Button>
  );

  // The prerendered answer is "English, web", so the canvas waits a frame instead. A reader
  // without scripts, a crawler among them, still gets the English destinations.
  if (!answered) {
    return (
      <>
        <TerminalStatePending testId="not-found-pending" />
        <noscript>
          <WebDestinations />
        </noscript>
      </>
    );
  }

  if (desktop) {
    return (
      <TerminalState
        testId="not-found-stage"
        tone="neutral"
        size="pane"
        figure={<BrandPortrait expression="curious" />}
        eyebrow={t('label')}
        title={t('appTitle')}
        body={t('appBody')}
        detail={(
          <code data-testid="not-found-address" className="inline-block max-w-full truncate rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] px-2 py-0.5 font-mono text-label leading-label text-[color:var(--color-text-tertiary)]">
            {safeDecode(pathname)}
          </code>
        )}
        actions={(
          <>
            {/* Through `cn`, or the base transparent border wins over the variant's by CSS order. */}
            <Link to="/$locale/topology/" params={params} data-testid="not-found-map" className={cn(buttonVariants({ variant: 'primary' }))}>
              <MapIcon size={ICON_SIZE.md} aria-hidden />
              {t('map')}
            </Link>
            <Button type="button" variant="outline" onClick={openSearch} data-testid="not-found-search">
              <Search size={ICON_SIZE.md} aria-hidden />
              {t('search')}
              <kbd className="ml-1 font-sans text-label leading-label text-[color:var(--color-text-tertiary)]">⌘K</kbd>
            </Button>
            {previous}
          </>
        )}
      />
    );
  }

  return (
    <TerminalState
      testId="not-found-stage"
      tone="neutral"
      figure={<BrandPortrait expression="curious" />}
      eyebrow={t('label')}
      title={t('title')}
      body={t('body')}
      chrome={<GatewayNav />}
      actions={
        (
          <>
            <Link to="/$locale/" params={params} className={cn(buttonVariants({ variant: 'primary' }))}>
              {t('home')}
            </Link>
            {previous}
          </>
        )
      }
      footer={<WebDestinations />}
    />
  );
}

/** The address as the person typed or followed it; a malformed escape stays as it came. */
function safeDecode(pathname: string): string {
  try {
    return decodeURI(pathname);
  } catch {
    return pathname;
  }
}

/**
 * Where a lost web visitor most likely meant to go: the download page and the guide at every width,
 * and the changelog below `sm`, in the URL's locale. The site bar names all four pages at every
 * width. The app draws none of this: it must not offer its own download.
 */
function WebDestinations() {
  const params = { locale: appLocaleOf(useLocale()) };
  const tNav = useTranslations('gatewayNav');
  const tDownload = useTranslations('download');
  const items = [
    { to: '/$locale/download/', label: tDownload('downloadSectionLabel'), testId: 'not-found-download', narrowOnly: false },
    { to: '/$locale/guide/', label: tNav('guide'), testId: 'not-found-guide', narrowOnly: false },
    { to: '/$locale/changelog/', label: tNav('changelog'), testId: 'not-found-changelog', narrowOnly: true },
  ] as const;
  return (
    <nav data-testid="not-found-destinations" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
      {items.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          params={params}
          data-testid={item.testId}
          className={controlClass({
            shape: 'link',
            tone: 'secondary',
            className: cn('touch-hit-expand', item.narrowOnly && 'sm:hidden'),
          })}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
