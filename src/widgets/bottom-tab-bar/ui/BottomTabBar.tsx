import { Link } from '@/shared/ui/routing/link';
import { useCommittedAddress } from '@/shared/lib/navigation/use-committed-address';
import { stripLocalePrefix } from '@/shared/lib/navigation/nav-destination';
import { useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';
import { Blocks, Building2, ChartLine, FolderKanban, Library, Map as MapIcon, ScrollText, Sun } from 'lucide-react';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { useLocalVaultState } from '@/entities/vault-session';
import { useMapReadingContext } from '@/shared/lib/navigation/map-reading-context';
import { topologyReturnAddress } from '@/entities/knowledge-graph';
import { useProjectsDoorAddress } from '@/features/project-data-source';
import { describeVaultShape } from '@/shared/lib/vault-folder/vault-shape';
import { isMapCanvasRoute, resolveActiveNavDestination, type AppNavDestinationId } from '@/shared/lib/navigation/nav-destination';
import {
  DESTINATION_ADDRESS,
  MOBILE_DESTINATION_IDS,
  ORGANIZATION_MOBILE_DESTINATION_IDS,
  WIKI_ONLY_MOBILE_DESTINATION_IDS,
  destinationsForVaultShape,
  type MobileDestinationId,
} from '@/shared/config/destinations';
import { isTauriVaultRuntime } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import type { AppAddress } from '@/shared/lib/navigation/app-address';

/** The runtime never changes after load, so subscribing is a formality. */
const subscribeToRuntime = () => () => {};
/** Prerender has no window, so the answer is **unknown** — never assume `false` (web). */
const getServerRuntimeSnapshot = (): boolean | null => null;

interface TabItem {
  id: AppNavDestinationId;
  address: AppAddress;
  labelKey: AppNavDestinationId;
  icon: typeof MapIcon;
}

// Mobile tab bar below lg; it shares `resolveActiveNavDestination` with the desktop rail so the two
// cannot disagree.
const TABS: ReadonlyArray<TabItem> = [
  ...MOBILE_DESTINATION_IDS.map((id) => ({
    id,
    address: DESTINATION_ADDRESS[id],
    labelKey: id,
    icon: ({
      map: MapIcon,
      architecture: Blocks,
      library: Library,
      projects: FolderKanban,
    } satisfies Record<MobileDestinationId, typeof MapIcon>)[id],
  })),
];
const WIKI_ONLY_TABS: ReadonlyArray<TabItem> = WIKI_ONLY_MOBILE_DESTINATION_IDS.map((id) => ({
  id,
  address: DESTINATION_ADDRESS[id],
  labelKey: id,
  icon: Library,
}));
const ORGANIZATION_TAB_ICON = {
  today: Sun,
  organizationMap: MapIcon,
  organization: Building2,
  measures: ChartLine,
  deliverables: ScrollText,
} satisfies Record<(typeof ORGANIZATION_MOBILE_DESTINATION_IDS)[number], typeof MapIcon>;
const ORGANIZATION_TABS: ReadonlyArray<TabItem> = ORGANIZATION_MOBILE_DESTINATION_IDS.map((id) => ({
  id,
  address: DESTINATION_ADDRESS[id],
  labelKey: id === 'organizationMap' ? 'map' : id,
  icon: ORGANIZATION_TAB_ICON[id],
}));

export function BottomTabBar() {
  const pathname = stripLocalePrefix(useCommittedAddress().pathname);
  const projectsDoorAddress = useProjectsDoorAddress();
  const t = useTranslations('nav');
  const tRail = useTranslations('navRail');
  const vault = useLocalVaultState('handle', 'manifest', 'partialTotal');
  const readingContext = useMapReadingContext(vault.handle);

  /** Above the early return to keep hook order stable. */
  const desktopRuntime = useSyncExternalStore(
    subscribeToRuntime,
    isTauriVaultRuntime,
    getServerRuntimeSnapshot,
  );

  const activeId = resolveActiveNavDestination(pathname);
  const desktopWithoutVault = desktopRuntime === true && !vault.manifest && !vault.partialTotal;
  if (desktopWithoutVault) {
    return null;
  }

  const visible = destinationsForVaultShape(vault.manifest ? describeVaultShape(vault.manifest.docs) : null);
  const mapTabs = TABS.filter((tab) => visible.has(tab.id));
  const shapeTabs = visible.has('organization') ? ORGANIZATION_TABS : mapTabs.length > 0 ? mapTabs : WIKI_ONLY_TABS;
  const tabs = shapeTabs.map((tab) => {
    if (tab.id === 'projects' && projectsDoorAddress) return { ...tab, address: projectsDoorAddress };
    if (tab.id === 'map' && !isMapCanvasRoute(pathname) && readingContext.selectedId) {
      return { ...tab, address: topologyReturnAddress(readingContext.selectedId) };
    }
    return tab;
  });


  return (
    <nav
      data-tabbar="primary"
      data-tabbar-min-height-token="--topology-bottom-tab-min-height"
      data-tabbar-bottom-reserve-token="--topology-mobile-bottom-tab-reserve"
      data-tabbar-surface-token="--topology-bottom-tab-surface"
      data-tabbar-border-token="--topology-bottom-tab-border"
      aria-label={t('primaryAriaLabel')}
      className="pointer-events-auto fixed inset-x-0 bottom-0 z-40 flex items-stretch justify-start overflow-x-auto border-t border-[color:var(--topology-bottom-tab-border)] bg-[color:var(--topology-bottom-tab-surface)] pb-[env(safe-area-inset-bottom)] shadow-[var(--shadow-elevation-dock-bottom)] sm:justify-around lg:hidden"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const active = activeId === tab.id;
        return (
          <Link
            key={tab.id}
            {...tab.address}
            aria-current={active ? 'page' : undefined}
            data-active={active ? 'true' : 'false'}
            className={
              active
                ? 'relative flex min-h-[var(--topology-bottom-tab-min-height)] min-w-14 flex-1 flex-col items-center justify-center gap-0.5 text-[color:var(--color-indigo-text-soft)] transition-colors active:bg-[color:var(--color-indigo-a08)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] focus-visible:ring-inset'
                : 'relative flex min-h-[var(--topology-bottom-tab-min-height)] min-w-14 flex-1 flex-col items-center justify-center gap-0.5 text-[color:var(--color-text-quaternary)] transition-colors active:bg-[color:var(--color-overlay-1)] active:text-[color:var(--color-text-secondary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] focus-visible:ring-inset'
            }
          >
            {active ? (
              <span
                aria-hidden
                className="absolute top-1 h-0.5 w-6 rounded-full bg-[color:var(--color-indigo-line-a90)]"
                data-active-indicator="true"
              />
            ) : null}
            <span
              className={
                active
                  ? 'inline-flex h-6 w-6 items-center justify-center rounded-card border border-[color:var(--color-indigo-a30)] bg-[color:var(--color-indigo-a10)] shadow-[0_0_0_1px_var(--color-indigo-line-a06)_inset]'
                  : 'inline-flex h-6 w-6 items-center justify-center rounded-card border border-transparent transition-colors'
              }
              data-tab-icon-shell={active ? 'active' : 'idle'}
            >
              <Icon size={ICON_SIZE.lg} aria-hidden />
            </span>
            <span className="text-caption font-[var(--font-weight-signature)] leading-display-tight">{tRail(tab.labelKey)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
