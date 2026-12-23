import { useLocale, useTranslations } from 'use-intl';
import { useTransition } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { isAppLocale, LOCALE_NAME_KEY, LOCALE_OWN_NAME, LOCALE_STORAGE_KEY } from '@/i18n/locales';
import { routing } from '@/i18n/routing';
import { isTauriVaultRuntime } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { writeStoredText } from '@/shared/lib/preferences/preference-storage/browser-storage';

export interface LocaleSwitchProps {
  locales?: readonly string[];
  onSwitchStart?: (nextLocale: string) => void;
  /** Show each language's own name where there is room, else its two-letter code. */
  ownNames?: boolean;
}

/** Persists the choice in localStorage so the root `/` redirect picks it up next visit. */
export function LocaleSwitch({ onSwitchStart, locales = routing.locales, ownNames = false }: LocaleSwitchProps = {}) {
  const t = useTranslations('locale');
  const locale = useLocale();
  const navigate = useNavigate();
  const [isPending, startTransition] = useTransition();

  function switchTo(next: string) {
    if (next === locale || !isAppLocale(next)) return;
    onSwitchStart?.(next);
    writeStoredText(LOCALE_STORAGE_KEY, next);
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
      options={locales.flatMap((code): { value: string; label: string; ariaLabel?: string }[] => {
        const nameKey = (LOCALE_NAME_KEY as Record<string, string>)[code];
        if (!nameKey || !t.has(nameKey)) return [];
        if (ownNames && isAppLocale(code)) return [{ value: code, label: LOCALE_OWN_NAME[code] }];
        const label = code.toUpperCase();
        return [{ value: code, label, ariaLabel: `${label} ${t(nameKey)}` }];
      })}
    />
  );
}
