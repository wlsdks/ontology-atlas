import { useLocale, useTranslations } from 'use-intl';
import { useTransition } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { isAppLocale, LOCALE_NAME_KEY, LOCALE_STORAGE_KEY } from '@/i18n/locales';
import { routing } from '@/i18n/routing';
import { isTauriVaultRuntime } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

export interface LocaleSwitchProps {
  locales?: readonly string[];
  onSwitchStart?: (nextLocale: string) => void;
}

/** Persists the choice in localStorage so the root `/` redirect picks it up next visit. */
export function LocaleSwitch({ onSwitchStart, locales = routing.locales }: LocaleSwitchProps = {}) {
  const t = useTranslations('locale');
  const locale = useLocale();
  const navigate = useNavigate();
  const [isPending, startTransition] = useTransition();

  function switchTo(next: string) {
    if (next === locale || !isAppLocale(next)) return;
    onSwitchStart?.(next);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // localStorage unavailable — proceed without persistence
    }
    // The same screen in the other language: only the `$locale` param changes; query and hash carry over.
    // A public page is its own prerendered document, so in a plain browser the switch is a page load.
    startTransition(() => {
      void navigate({
        to: './',
        params: (previous) => ({ ...previous, locale: next }),
        search: true,
        hash: true,
        replace: true,
        resetScroll: false,
        reloadDocument: !isTauriVaultRuntime(),
      });
    });
  }

  return (
    <SegmentedControl
      ariaLabel={t('switcher')}
      value={locale}
      busy={isPending}
      onChange={(next) => switchTo(next)}
      options={locales.flatMap((code) => {
        const nameKey = (LOCALE_NAME_KEY as Record<string, string>)[code];
        if (!nameKey || !t.has(nameKey)) return [];
        const label = code.toUpperCase();
        return [{ value: code, label, ariaLabel: `${label} ${t(nameKey)}` }];
      })}
    />
  );
}
