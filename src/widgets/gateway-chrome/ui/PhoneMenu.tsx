import { useEffect, useRef, type KeyboardEvent } from 'react';
import { Menu, X } from 'lucide-react';
import { useTranslations } from 'use-intl';
import type { AppLocale } from '@/i18n/locales';
import { LocaleSwitch } from '@/features/locale-switch';
import { cn } from '@/shared/lib/cn';
import { GITHUB_REPO_URL, MAKER_LINKEDIN_URL, xProfileUrl } from '@/shared/config/site/social-links';
import { Link } from '@/shared/ui/routing/link';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

export interface PhoneMenuProps {
  pages: readonly { page: string; to: '/$locale/overview/' | '/$locale/download/' | '/$locale/changelog/' | '/$locale/guide/'; label: string }[];
  current: string | null;
  params: { locale: AppLocale };
}

/** Names of places, the same in every language. */
const PROFILES = Object.entries({ GitHub: GITHUB_REPO_URL, X: xProfileUrl(), LinkedIn: MAKER_LINKEDIN_URL }).filter((each): each is [string, string] => each[1] !== null);
const ROW = 'flex min-h-13 w-full items-center text-title leading-title';

/**
 * The website's bar on a phone holds one button; under it stand the site's pages, the languages and the
 * profiles. It is a `details`, so it opens without the page's code. A press beside it or Escape closes it.
 */
export function PhoneMenu({ pages, current, params }: PhoneMenuProps) {
  const t = useTranslations('download.tabs');
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const closeBeside = (event: PointerEvent) => {
      const element = menu.current;
      if (element?.open && !element.contains(event.target as Node)) element.open = false;
    };
    document.addEventListener('pointerdown', closeBeside);
    return () => document.removeEventListener('pointerdown', closeBeside);
  }, []);
  const closeOnEscape = (event: KeyboardEvent<HTMLDetailsElement>) => {
    if (event.key !== 'Escape' || !event.currentTarget.open) return;
    event.stopPropagation();
    event.currentTarget.open = false;
    event.currentTarget.querySelector('summary')?.focus();
  };

  return (
    <details ref={menu} onKeyDown={closeOnEscape} data-testid="site-menu" className="group ml-auto md:hidden">
      <summary
        aria-label={t('menu')}
        className="-mr-2.5 flex size-11 list-none items-center justify-center rounded-chip text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] [&::-webkit-details-marker]:hidden"
      >
        <Menu size={ICON_SIZE.lg} aria-hidden className="size-5 group-open:hidden" />
        <X size={ICON_SIZE.lg} aria-hidden className="size-5 hidden group-open:block" />
      </summary>
      <div className="absolute inset-x-0 top-full max-h-[calc(100dvh-3.5rem)] overflow-y-auto border-b border-[color:var(--color-divider)] bg-[color:var(--color-canvas)] px-5 pb-6 pt-2 shadow-[var(--shadow-elevation-2)]">
        <ul>
          {pages.map(({ page, to, label }) => (
            <li key={page}>
              <Link
                to={to}
                params={params}
                data-testid={`gateway-tab-${page}`}
                aria-current={page === current ? 'page' : undefined}
                className={cn(controlClass({ shape: 'link', tone: page === current ? 'strong' : 'secondary', hoverInk: 'strong' }), ROW, page === current && 'font-[var(--font-weight-emphasis)]')}
              >
                {label}
              </Link>
            </li>
          ))}
        </ul>
        <div className="mt-4 [&_button]:min-h-11 [&_button]:min-w-12">
          <LocaleSwitch />
        </div>
        <p className="mt-4 flex gap-6">
          {PROFILES.map(([name, href]) => (
            <a key={name} href={href} target="_blank" rel="noreferrer noopener" className={cn(controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong' }), 'min-h-11 items-center text-body-lg leading-body-lg')}>
              {name}
            </a>
          ))}
        </p>
      </div>
    </details>
  );
}
