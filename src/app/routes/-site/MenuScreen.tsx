import { useEffect, useRef, type ReactNode } from 'react';
import { Navigate, useRouterState } from '@tanstack/react-router';
import { useLocale, useTranslations } from 'use-intl';
import { useDataSourceMode, useLocalVaultState } from '@/entities/vault-session';
import { appLocaleOf, type AppLocale } from '@/i18n/locales';
import { railDestinationsForVaultShape } from '@/shared/config/destinations';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { contentsOfFolder } from '@/shared/lib/vault-folder/folder-contents';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { useToast } from '@/shared/ui';
import { useOrganizationFolderOpen } from '@/views/organization';

/** The open folder's map, with a toast that says why the address did not open its own screen. */
export function MapWithReason({ locale, reason, organization = false }: { locale: AppLocale; reason: string | null; organization?: boolean }) {
  const toast = useToast();
  const said = useRef(false);
  useEffect(() => {
    if (!reason || said.current) return;
    said.current = true;
    toast.show(reason, 'info');
  }, [reason, toast]);
  return <Navigate to={organization ? '/$locale/organization-map/' : '/$locale/topology/'} params={{ locale }} replace />;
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
