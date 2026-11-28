import type { AppLocale } from '@/i18n/locales';

/**
 * The workbench's whole message catalog, fetched as one chunk per locale instead of riding in the
 * page's HTML, where a first-time visitor who sees only the gateway would pay for about 420 KB of
 * it. The app layout's route loads it before any workbench screen renders
 * (`src/app/routes/$locale/_app/route.tsx`); the browser caches the chunk across pages.
 *
 * Dynamic imports only: a static import would put all four locales into every page's JavaScript
 * (`standalone-messages-server-only.contract.test.ts`).
 */
export type MessageCatalog = Record<string, unknown>;

function importCatalog(locale: AppLocale): Promise<{ default: MessageCatalog }> {
  // One literal per locale, so the bundler emits one chunk each and nothing else.
  switch (locale) {
    case 'ko':
      return import('@/messages/ko.json');
    case 'ja':
      return import('@/messages/ja.json');
    case 'zh':
      return import('@/messages/zh.json');
    default:
      return import('@/messages/en.json');
  }
}

/** The catalog of one language. The module registry keeps a chunk once it has arrived, so a second call fetches nothing. */
export async function loadWorkbenchCatalog(locale: AppLocale): Promise<MessageCatalog> {
  return (await importCatalog(locale)).default;
}
