import { Navigate } from '@tanstack/react-router';
import { useLocale } from 'use-intl';

import { appLocaleOf } from '@/i18n/locales';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';

import { ForYouUnlessOrganization } from './ForYouUnlessOrganization';

/**
 * Where a bookmark to `/for-you` lands now that For you is Agents' Needs input group: Agents with
 * that group in view, or Today in an organization folder, whose own For you it is.
 */
export function ForYouAddress() {
  const locale = appLocaleOf(useLocale());
  return (
    <ForYouUnlessOrganization>
      <Navigate {...DESTINATION_ADDRESS.forYou} params={{ locale }} replace />
    </ForYouUnlessOrganization>
  );
}
