import { useTranslations } from 'use-intl';

import type { SettingValueName } from '@/shared/lib/settings/settings-entry';

/** Words a value by its name's message, or by the person's own text. */
export function useValueText(): (name: SettingValueName) => string {
  const t = useTranslations();
  return (name) => ('text' in name ? name.text : t(name.key, name.values));
}
