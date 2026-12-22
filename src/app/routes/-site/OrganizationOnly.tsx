import { useEffect, useRef, type ReactNode } from 'react';
import { Navigate, useRouterState } from '@tanstack/react-router';
import { useLocale, useTranslations } from 'use-intl';
import { useDataSourceMode, useLocalVaultState } from '@/entities/vault-session';
import { appLocaleOf, type AppLocale } from '@/i18n/locales';
import { NOT_FOUND_MESSAGES } from '@/i18n/not-found-messages';
import { DESTINATION_ADDRESS, railDestinationsForVaultShape, type DestinationId } from '@/shared/config/destinations';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { contentsOfFolder } from '@/shared/lib/vault-folder/folder-contents';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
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

/** The open folder's map, with a toast that says why the address did not open its own screen. */
function MapWithReason({ locale, reason, organization = false }: { locale: AppLocale; reason: string | null; organization?: boolean }) {
  const toast = useToast();
  const said = useRef(false);
  useEffect(() => {
    if (!reason || said.current) return;
    said.current = true;
    toast.show(reason, 'info');
  }, [reason, toast]);
  return <Navigate to={organization ? '/$locale/organization-map/' : '/$locale/topology/'} params={{ locale }} replace />;
}

function OrganizationScreenReason({ locale }: { locale: AppLocale }) {
  const t = useTranslations('notFound');
  const tRail = useTranslations('navRail');
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const folder = useLocalVaultState('handle').handle?.name ?? '';
  const screen = organizationScreenAt(pathname);
  return <MapWithReason locale={locale} reason={screen && folder ? t('organizationOnlyRedirect', { screen: tRail(screen), folder }) : null} />;
}

/**
 * Wiki or Automations, whose address every folder keeps but not every folder's menu holds. Switching
 * from a folder that has the screen to one whose menu lacks it moves to that folder's map and a toast
 * says so. Opening the address by a key, a settings row or a run's door still opens the screen.
 */
export function MenuScreen({ screen, children }: { screen: 'library' | 'automations'; children: ReactNode }) {
  const t = useTranslations('notFound');
  const tRail = useTranslations('navRail');
  const locale = appLocaleOf(useLocale());
  const open = useOrganizationFolderOpen();
  const { handle, manifest } = useLocalVaultState('handle', 'manifest');
  const local = useDataSourceMode() === 'local';
  const folder = local && handle && manifest && open !== 'opening' ? getTauriVaultRootPath(handle) ?? handle.name : null;
  const holds = folder !== null && railDestinationsForVaultShape(contentsOfFolder(manifest).shape).has(screen);
  // The folder this history entry was opened in, while its menu held the screen. It outlives the
  // screen's own state, which the switch rebuilds, and a new visit is a new entry, so only a switch
  // under the same entry moves on.
  const entry = useRouterState({ select: (state) => state.location.state.__TSR_key });
  const [held, setHeld] = useArrivalMemory<string | null>(entry ? `menu-screen:${screen}:${entry}` : null, null);
  useEffect(() => {
    if (holds && folder !== held) setHeld(folder);
  }, [folder, held, holds, setHeld]);
  if (folder === null || holds || held === null || held === folder) return children;
  return <MapWithReason locale={locale} organization={open === 'organization'} reason={t('menuLacksScreen', { screen: tRail(screen), folder: handle?.name ?? '' })} />;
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
  if (local) return <OrganizationScreenReason locale={locale} />;
  return website === 'page' ? children : <NotFoundScreen standaloneMessages={NOT_FOUND_MESSAGES} />;
}
