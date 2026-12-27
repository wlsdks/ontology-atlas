import { useMemo, useSyncExternalStore, type ReactNode, type Ref } from 'react';
import { Bell, GitBranchPlus, HardDrive, Info, Monitor, ShieldCheck, SquareTerminal, Wrench, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useIsHandOffered } from '@/features/mac-hand';
import { controlClass } from '@/shared/ui/control-class';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import type { AtlasIconName } from '@/shared/ui/atlas-icon/atlas-glyphs';
import { DESTINATION_ICON } from '@/shared/config/destinations';

import { SETTINGS_CATALOG } from '../model/catalog';
import { isSectionShown, SETTINGS_NAV_GROUPS } from '../model/settings-sections';
import type { SettingsSearchItem } from '../model/settings-search';
import { screenPathOf } from '@/shared/lib/navigation/app-address';
import { subscribeToPreferenceChange } from '@/shared/lib/preferences/preference-storage/preference-change-event';
import { SETTINGS_SECTION_SCOPE, type SettingsSectionId } from '@/shared/lib/settings/settings-entry';

/** The Map, Workshop, Wiki and Agents sections set up those destinations, so they carry their drawings. */
const SECTION_ICON: Record<SettingsSectionId, LucideIcon | AtlasIconName> = {
  screen: Monitor,
  map: DESTINATION_ICON.map,
  workshop: DESTINATION_ICON.workStatus,
  newTask: GitBranchPlus,
  terminal: SquareTerminal,
  library: DESTINATION_ICON.library,
  notify: Bell,
  agents: DESTINATION_ICON.agents,
  privacy: ShieldCheck,
  workspace: HardDrive,
  about: Info,
  advanced: Wrench,
};

const NAV_ROW_HOVER =
  'hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]';

const DESTINATION_SEGMENTS = ['agents', 'automations', 'git', 'projects'] as const;

/** The ids of entries whose row is not drawn now, joined, so an unrelated change keeps the string. */
function unavailableSettingIds(): string {
  return SETTINGS_CATALOG.filter((entry) => entry.available?.() === false).map((entry) => entry.id).join('\n');
}

/** Whose values the narrower rows hold now, joined for the same reason. */
const scopeNames = (): string => SETTINGS_CATALOG.map((entry) => entry.scopeName?.() ?? '').join('\n');

const NONE_UNAVAILABLE = (): string => '';

/** The searchable entries: every catalog entry whose row is drawn now, read again on each preference change. */
export function useSettingsSearchItems(): SettingsSearchItem[] {
  const t = useTranslations();
  const tNav = useTranslations('nav.settingsMenu');
  const tRail = useTranslations('navRail');
  // The desk tells it a moment after the start and as no preference; this reads the entries again then.
  useIsHandOffered();
  const unavailable = useSyncExternalStore(subscribeToPreferenceChange, unavailableSettingIds, NONE_UNAVAILABLE);
  const named = useSyncExternalStore(subscribeToPreferenceChange, scopeNames, NONE_UNAVAILABLE);
  return useMemo(() => {
    const names = named.split('\n');
    const hidden = new Set(unavailable.split('\n'));
    return SETTINGS_CATALOG.map((entry, index) => ({ entry, name: names[index] })).filter(({ entry }) => !hidden.has(entry.id)).map(({ entry, name }) => {
      const label = t(entry.labelKey);
      const segment = entry.address && screenPathOf(entry.address).split('/').find(Boolean);
      const place = DESTINATION_SEGMENTS.find((id) => id === segment);
      return {
        id: entry.id,
        section: entry.section,
        label,
        keywords: entry.keywordsKey ? t(entry.keywordsKey) : '',
        sectionLabel: tNav(`section.${entry.section}`),
        scopeLabel: name || tNav(`scope.${SETTINGS_SECTION_SCOPE[entry.section]}`),
        opensLabel: entry.address ? (place ? tRail(place) : label) : undefined,
      };
    });
  }, [t, tNav, tRail, unavailable, named]);
}

export function SettingsNav({
  shownSection,
  changedSections,
  onSelect,
  searchField,
  heading,
  navRef,
}: {
  shownSection: SettingsSectionId | null;
  /** Sections holding a setting that differs from its default, each marked with a dot. */
  changedSections: ReadonlySet<SettingsSectionId>;
  onSelect: (section: SettingsSectionId) => void;
  searchField: ReactNode;
  heading: ReactNode;
  navRef: Ref<HTMLElement>;
}) {
  const t = useTranslations('nav.settingsMenu');
  const sheet = useTranslations('settingsSheet');
  return (
    <nav
      ref={navRef}
      aria-label={t('title')}
      data-testid="app-settings-nav"
      className="flex shrink-0 flex-col gap-2 border-[color:var(--color-border-soft)] p-2 w-[13.75rem] pt-6 pb-1 overflow-x-hidden overflow-y-auto border-b-0 border-r"
    >
      {heading}
      <div>{searchField}</div>
      <div className="gap-1 block">
        {SETTINGS_NAV_GROUPS.map((group) => (
          <div
            key={group.scope}
            role="group"
            aria-label={t(`scope.${group.scope}`)}
            data-testid={`app-settings-nav-group-${group.scope}`}
            className="shrink-0 gap-1 mt-1.5 block w-auto border-t border-[color:var(--color-divider)] pt-1.5 first:mt-0 first:border-t-0 first:pt-0"
          >
            <p className="px-3 pb-1 font-mono text-label font-[var(--font-weight-signature)] uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-tertiary)] block">
              {t(`scope.${group.scope}`)}
            </p>
            {group.sections.filter(isSectionShown).map((item) => {
              const active = item === shownSection;
              const Icon = SECTION_ICON[item];
              return (
                <button
                  key={item}
                  type="button"
                  data-testid={`app-settings-nav-${item}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onSelect(item)}
                  className={controlClass({
                    shape: 'row',
                    size: 'md',
                    tone: active ? 'strong' : 'default',
                    className: `shrink-0 gap-2 rounded-card px-3 py-2 w-full whitespace-normal ${
                      active ? 'bg-[color:var(--color-overlay-3)]' : NAV_ROW_HOVER
                    }`,
                  })}
                >
                  {typeof Icon === 'string' ? (
                    <AtlasIcon name={Icon} size={16} className="size-4 shrink-0" />
                  ) : (
                    <Icon size={16} aria-hidden className="size-4 shrink-0" />
                  )}
                  <span className="min-w-0 text-left">{t(`section.${item}`)}</span>
                  {changedSections.has(item) ? (
                    <span data-testid={`app-settings-nav-changed-${item}`} className="ml-auto flex shrink-0 items-center pl-1">
                      <span aria-hidden className="size-1.5 rounded-full bg-[color:var(--color-text-secondary)]" />
                      <span className="sr-only">{sheet('sectionChanged')}</span>
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </nav>
  );
}
