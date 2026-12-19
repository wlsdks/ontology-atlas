import { createFileRoute, redirect } from '@tanstack/react-router';

import { detectLocale } from '@/i18n/detect-locale';
import { LOCALE_STORAGE_KEY } from '@/i18n/locales';
import { readStoredText } from '@/shared/lib/preferences/preference-storage/browser-storage';

function storedLocale(): string | null {
  return readStoredText(LOCALE_STORAGE_KEY);
}

/**
 * `/` decides the language and nothing else: the stored choice, else the system list. Query and hash
 * carry deep links such as `/?p=…` and arrive unchanged.
 */
export const Route = createFileRoute('/')({
  beforeLoad: () => {
    const languages = navigator.languages?.length ? navigator.languages : [navigator.language || 'en'];
    throw redirect({ to: '/$locale/', params: { locale: detectLocale(languages, storedLocale()) }, search: true, hash: true });
  },
});
