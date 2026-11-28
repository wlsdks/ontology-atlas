import { Fragment } from 'react';
import type { AppLocale } from '@/i18n/locales';
import { routing } from '@/i18n/routing';

const NATIVE_NAME: Record<AppLocale, string> = {
  en: 'English',
  ko: '한국어',
  ja: '日本語',
  zh: '简体中文',
};

/**
 * What `/` shows while its inline script (`scripts/web/site/root-redirect-script.ts`) sends the visitor to a
 * language, and what stays for a visitor whose browser runs no script: the languages as plain links. The
 * choice of language is made once, in the boot script (`src/i18n/boot-script.ts`), which also settles it
 * for every other page.
 *
 * The root decides the locale and nothing else. Restoring the last route would make the gateway's face
 * depend on each visitor's history; in the app `/` has a vault and goes to the map anyway. Falsifier:
 * people re-navigating to the map on every entry calls for a better gateway path to the map, not restoration.
 */
export function LocaleRedirect() {
  return (
    <div
      className="flex min-h-[60vh] items-center justify-center"
      style={{
        minHeight: '60vh',
        background: 'var(--color-canvas)',
        color: 'var(--color-text-secondary)',
      }}
    >
      <p
        className="text-body-lg text-[color:var(--color-text-tertiary)]"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.5rem',
          margin: 0,
        }}
      >
        Opening Ontology Atlas…
        {routing.locales.map((locale, index) => (
          <Fragment key={locale}>
            {index > 0 && <span aria-hidden="true">·</span>}
            {/* A raw `<a>`: this fallback must survive failed hydration. */}
            <a style={{ color: 'var(--color-indigo-accent)' }} href={`/${locale}/`}>
              {NATIVE_NAME[locale] ?? locale}
            </a>
          </Fragment>
        ))}
        <noscript>
          JavaScript is required for automatic routing.
        </noscript>
      </p>
    </div>
  );
}
