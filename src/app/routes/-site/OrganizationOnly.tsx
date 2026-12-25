import { useEffect, useRef, type ReactNode } from 'react';
import { Navigate, useRouterState } from '@tanstack/react-router';
import { useLocale, useTranslations } from 'use-intl';
import { useDataSourceMode, useLocalVaultState } from '@/entities/vault-session';
import { appLocaleOf, type AppLocale } from '@/i18n/locales';
import { NOT_FOUND_MESSAGES } from '@/i18n/not-found-messages';
import { ORGANIZATION_ONLY_DESTINATIONS, destinationName, type RailDestinationId } from '@/shared/config/destinations';
import { resolveActiveNavDestination } from '@/shared/lib/navigation/nav-destination';
import { useToast } from '@/shared/ui';
import { useOrganizationFolderOpen } from '@/views/organization';
import { NotFoundScreen } from '@/views/terminal-state';

/** The organization screen at `pathname` (`/ko/measures/` → `measures`), or `null`. */
export function organizationScreenAt(pathname: string): RailDestinationId | null {
  const screen = resolveActiveNavDestination(pathname);
  return screen && ORGANIZATION_ONLY_DESTINATIONS.has(screen) ? screen : null;
}

/** The open folder's map, with a toast that says why the address did not open its own screen. */
function MapWithReason({ locale, reason }: { locale: AppLocale; reason: string | null }) {
  const toast = useToast();
  const said = useRef(false);
  useEffect(() => {
    if (!reason || said.current) return;
    said.current = true;
    toast.show(reason, 'info');
  }, [reason, toast]);
  return <Navigate to="/$locale/topology/" params={{ locale }} replace />;
}

function OrganizationScreenReason({ locale }: { locale: AppLocale }) {
  const t = useTranslations('notFound');
  const tRail = useTranslations('navRail');
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const folder = useLocalVaultState('handle').handle?.name ?? '';
  const screen = organizationScreenAt(pathname);
  return <MapWithReason locale={locale} reason={screen && folder ? t('organizationOnlyRedirect', { screen: tRail(destinationName(screen)), folder }) : null} />;
}

/**
 * A screen only an organization folder has. In the app a link that opens it in a codebase folder moves
 * to that folder's map instead of a dead end, and a toast names why; a folder change is answered
 * before this, by `FolderScreen`. The website answers
 * with the not-found screen, or with the screen itself where it has a page there (`website="page"`).
 */
export function OrganizationOnly({ children, website = 'not-found' }: { children: ReactNode; website?: 'not-found' | 'page' }) {
  const open = useOrganizationFolderOpen();
  const local = useDataSourceMode() === 'local';
  const locale = appLocaleOf(useLocale());
  if (open !== 'codebase') return children;
  if (local) return <OrganizationScreenReason locale={locale} />;
  return website === 'page' ? children : <NotFoundScreen standaloneMessages={NOT_FOUND_MESSAGES} />;
}
