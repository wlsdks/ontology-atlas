import { useEffect, useRef, type ReactNode } from 'react';
import { Navigate } from '@tanstack/react-router';
import { useLocale, useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { appLocaleOf } from '@/i18n/locales';
import { isOrganizationFolder } from '@/shared/lib/vault-folder/folder-contents';
import { useToast } from '@/shared/ui';

/** Today, with a toast that says why the address did not open For you. */
function TodayWithReason() {
  const t = useTranslations('forYou');
  const toast = useToast();
  const locale = appLocaleOf(useLocale());
  const said = useRef(false);
  useEffect(() => {
    if (said.current) return;
    said.current = true;
    toast.show(t('organizationRedirect'), 'info');
  }, [t, toast]);
  return <Navigate to="/$locale/today/" params={{ locale }} replace />;
}

/** An organization folder's rulings and drafts wait on Today, its own For you, so there this address opens Today. */
export function ForYouUnlessOrganization({ children }: { children: ReactNode }) {
  const { manifest } = useLocalVaultState('manifest');
  return manifest && isOrganizationFolder(manifest) ? <TodayWithReason /> : children;
}
