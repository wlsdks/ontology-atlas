import { useEffect } from 'react';
import { useTranslations } from 'use-intl';

import { FEATURES } from '@/features/listed';
import type { Feature } from '@/shared/lib/features/define-feature';
import type { SettingsSectionId } from '@/shared/lib/settings/settings-entry';
import { Button } from '@/shared/ui/controls/button';
import { FeaturePart } from '@/shared/ui/features/feature-part';
import { SettingsGroup, SettingsRow } from '@/shared/ui/settings/settings-rows';

export const SETTINGS_ARRIVING_ATTRIBUTE = 'data-settings-arriving';

/** Stands in for a group that still loads; it leaves once the group's rows are drawn. */
function Arriving({ onArrive }: { onArrive: () => void }) {
  useEffect(() => onArrive, [onArrive]);
  return <span hidden {...{ [SETTINGS_ARRIVING_ATTRIBUTE]: '' }} />;
}

function NotShown({ rows, onRetry }: { rows: NonNullable<Feature['settings']>['rows']; onRetry: () => void }) {
  const t = useTranslations();
  const sheet = useTranslations('settingsSheet');
  return (
    <div role="alert">
      <SettingsGroup>
        <SettingsRow
          label={sheet('groupFailed')}
          caption={sheet('groupFailedCaption', { settings: rows.map(({ labelKey }) => t(labelKey)).join(' · ') })}
          captionTone="warning"
          control={<Button variant="outline" size="sm" onClick={onRetry}>{sheet('groupFailedRetry')}</Button>}
        />
      </SettingsGroup>
    </div>
  );
}

/** The listed features' groups of one section, below the section's own. `onArrive` must be stable. */
export function FeatureSettings({ section, onArrive }: { section: SettingsSectionId; onArrive: () => void }) {
  return FEATURES.map(({ id, settings }) =>
    settings?.section === section ? (
      <FeaturePart
        key={id}
        id={id}
        waiting={<Arriving onArrive={onArrive} />}
        failed={(retry) => <NotShown rows={settings.rows} onRetry={retry} />}
      >
        <settings.group />
      </FeaturePart>
    ) : null,
  );
}
