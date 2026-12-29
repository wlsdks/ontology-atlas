import { useMemo } from 'react';
import { useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { useDestinationsHere } from '@/features/mac-hand';
import { destinationsForVaultShape, EXAMPLE_DESTINATIONS, FOLDER_OPTIONAL_DESTINATIONS } from '@/shared/config/destinations';
import { keysOfRow, SHORTCUT_SECTIONS, type ShortcutKey, type ShortcutRow } from '@/shared/config/keyboard-shortcuts';
import { isApplePlatform, keyName } from '@/shared/lib/keyboard/command-key';
import { useDestinationsOnThisSystem } from '@/shared/lib/navigation/use-destinations-on-this-system';
import { contentsOfFolder } from '@/shared/lib/vault-folder/folder-contents';

import { SettingsGroup } from '../settings-primitives';

function useShownDestinations() {
  const { example, manifest } = useLocalVaultState('example', 'manifest');
  const ofFolder = useMemo(
    () => (example ? EXAMPLE_DESTINATIONS : manifest ? destinationsForVaultShape(contentsOfFolder(manifest).shape) : FOLDER_OPTIONAL_DESTINATIONS),
    [example, manifest],
  );
  return useDestinationsOnThisSystem(useDestinationsHere(ofFolder));
}

function Shortcut({ row }: { row: ShortcutRow }) {
  const t = useTranslations('searchWidgets.shortcuts');
  const tWorkarounds = useTranslations('topology.workarounds');
  const nameOf = (key: ShortcutKey) => (typeof key === 'string' ? keyName(key) : t(`keys.${key.i18nKey}`));
  return (
    <div className="flex min-h-8 min-w-0 items-center justify-between gap-3">
      <dt className="min-w-0 text-body leading-body text-[color:var(--color-text-secondary)]">
        {row.labelIn ? tWorkarounds(row.labelKey) : t(`rows.${row.labelKey}`)}
      </dt>
      <dd className="flex shrink-0 items-center gap-1">
        {keysOfRow(row, isApplePlatform()).map((key, index) => (
          <kbd
            key={index}
            className="inline-flex h-6 min-w-6 items-center justify-center rounded-chip border border-[color:var(--color-overlay-3)] bg-[color:var(--color-elevated)] px-1.5 font-mono text-label tabular-nums text-[color:var(--color-text-secondary)]"
          >
            {nameOf(key)}
          </kbd>
        ))}
      </dd>
    </div>
  );
}

/** Every key the open folder's screens answer, from the list the ? sheet draws. */
export function ShortcutsPane() {
  const t = useTranslations('searchWidgets.shortcuts');
  const shownDestinations = useShownDestinations();
  return (
    <div className="grid min-w-0 gap-6" data-testid="app-settings-shortcuts" data-setting-id="keyboard-shortcuts">
      {SHORTCUT_SECTIONS.map(({ titleKey, rows }) => (
        <SettingsGroup key={titleKey} label={t(`sections.${titleKey}`)}>
          <dl className="grid grid-cols-2 gap-x-8 px-4 py-2">
            {rows
              .filter(({ destination }) => destination === undefined || shownDestinations.has(destination))
              .map((row, index) => (
                <Shortcut key={`${row.labelKey}-${index}`} row={row} />
              ))}
          </dl>
        </SettingsGroup>
      ))}
    </div>
  );
}
