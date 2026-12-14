import { useEffect, useRef, type ReactNode } from 'react';
import { Navigate, useRouterState } from '@tanstack/react-router';
import { useLocale, useTranslations } from 'use-intl';
import { useDataSourceMode, useLocalVaultState } from '@/entities/vault-session';
import { appLocaleOf, type AppLocale } from '@/i18n/locales';
import { NOT_FOUND_MESSAGES } from '@/i18n/not-found-messages';
import { DESTINATION_ADDRESS, type DestinationId } from '@/shared/config/destinations';
import { useToast } from '@/shared/ui';
import { useOrganizationFolderOpen } from '@/views/organization';
import { NotFoundScreen } from '@/views/terminal-state';

/** The screens only an organization folder has, by the rail label that names each. */
const ORGANIZATION_SCREENS = ['today', 'organizationMap', 'flow', 'organization', 'measures', 'deliverables'] as const satisfies readonly DestinationId[];

type OrganizationScreen = (typeof ORGANIZATION_SCREENS)[number];

/** The rail key naming the screen at `pathname` (`/ko/measures/` → `measures`), or `null`. */
export function organizationScreenAt(pathname: string): OrganizationScreen | null {
  const segment = pathname.split('/').filter(Boolean)[1] ?? '';
  return ORGANIZATION_SCREENS.find((id) => DESTINATION_ADDRESS[id].to === `/$locale/${segment}/`) ?? null;
}

/** The map, with a toast that says why the address did not open its own screen. */
function MapWithReason({ locale }: { locale: AppLocale }) {
  const t = useTranslations('notFound');
  const tRail = useTranslations('navRail');
  const toast = useToast();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const folder = useLocalVaultState('handle').handle?.name ?? '';
  const screen = organizationScreenAt(pathname);
  const reason = screen && folder ? t('organizationOnlyRedirect', { screen: tRail(screen), folder }) : null;
  const said = useRef(false);
  useEffect(() => {
    if (!reason || said.current) return;
    said.current = true;
    toast.show(reason, 'info');
  }, [reason, toast]);
  return <Navigate to="/$locale/topology/" params={{ locale }} replace />;
}

/**
 * A screen only an organization folder has. Switching to a codebase folder keeps the address, so the
 * app moves to that folder's map instead of a dead end, and a toast names why. The website answers
 * with the not-found screen, or with the screen itself where it has a page there (`website="page"`).
 */
export function OrganizationOnly({ children, website = 'not-found' }: { children: ReactNode; website?: 'not-found' | 'page' }) {
  const open = useOrganizationFolderOpen();
  const local = useDataSourceMode() === 'local';
  const locale = appLocaleOf(useLocale());
  if (open !== 'codebase') return children;
  if (local) return <MapWithReason locale={locale} />;
  return website === 'page' ? children : <NotFoundScreen standaloneMessages={NOT_FOUND_MESSAGES} />;
}
