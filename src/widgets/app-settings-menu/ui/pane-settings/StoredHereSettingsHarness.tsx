import { useState, useSyncExternalStore } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { harnessSettings, keepHarnessSetting } from '@/shared/lib/harness-improve/harness-settings';
import { deleteHarnessImproveHistory, type HarnessImproveRetention } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

import { SegmentSwitch, SettingsRow } from '../settings-primitives';
import { ArmedChip } from '@/shared/ui/controls/armed-chip';
import { formatStoredBytes } from './stored-bytes';

type Outcome = 'deleted' | 'failed' | null;

const RETENTIONS = [
  ['d30', 'harnessRetention30'],
  ['d120', 'harnessRetention120'],
  ['d365', 'harnessRetention365'],
  ['off', 'harnessRetentionOff'],
] as const satisfies ReadonlyArray<readonly [HarnessImproveRetention, string]>;

/**
 * Harness history in Stored on this computer: its size and Delete, the background check's switch,
 * how long numbers stay, and Claude Code's own session retention, which Atlas only reads. App only;
 * a refused settings read says so in place of the rows, and a change that did not save says so
 * under the row it was made in.
 */
export function StoredHereSettingsHarness() {
  const t = useTranslations('settingsPrivacy.storedHere');
  const locale = useLocale();
  const held = useSyncExternalStore(harnessSettings.subscribe, harnessSettings.read, () => null);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [unsaved, setUnsaved] = useState<'enabled' | 'retention' | null>(null);

  if (held === null) return null;
  if (held === 'failed') {
    return (
      <SettingsRow
        settingId="stored-here"
        testId="app-settings-harness-history"
        label={t('harnessLabel')}
        caption={t('harnessUnread')}
        captionTone="danger"
        control={null}
      />
    );
  }

  const settings = held.value;
  const save = (row: 'enabled' | 'retention', kept: Promise<void>) => {
    setUnsaved(null);
    return kept.catch(() => setUnsaved(row));
  };
  const setEnabled = (next: boolean) => save('enabled', keepHarnessSetting('enabled', next));
  const setRetention = (next: HarnessImproveRetention) => save('retention', keepHarnessSetting('retention', next));
  const remove = async () => {
    try {
      await deleteHarnessImproveHistory();
      setOutcome('deleted');
    } catch {
      setOutcome('failed');
    }
    await harnessSettings.refresh();
  };

  const sizeCaption = outcome === 'failed'
    ? t('harnessFailed')
    : outcome === 'deleted'
      ? t('harnessDeleted')
      : settings.totalBytes === 0
        ? t('empty')
        : t('harnessSize', { size: formatStoredBytes(settings.totalBytes, locale), count: settings.repoCount });
  const claudeRetention = settings.claudeCleanupDays === null
    ? t('claudeRetentionDefault')
    : t('claudeRetention', { days: settings.claudeCleanupDays });
  const retentionCaption = settings.retention === 'off' ? `${t('harnessOffCaption')} ${claudeRetention}` : claudeRetention;

  return (
    <>
      <SettingsRow
        settingId="stored-here"
        testId="app-settings-harness-history"
        label={t('harnessLabel')}
        caption={sizeCaption}
        captionTone={outcome === 'failed' ? 'danger' : 'neutral'}
        control={
          settings.totalBytes > 0 ? (
            <ArmedChip
              label={t('delete')}
              armedLabel={t('deleteArmed')}
              ariaLabel={t('harnessLabel')}
              onConfirm={remove}
              testId="app-settings-harness-history-delete"
            />
          ) : null
        }
      />
      <SettingsRow
        settingId="harness-check"
        testId="app-settings-harness-switch-row"
        label={t('harnessSwitch')}
        caption={unsaved === 'enabled' ? t('harnessUnsaved') : t('harnessCaption')}
        captionTone={unsaved === 'enabled' ? 'danger' : 'neutral'}
        control={
          <SegmentSwitch
            ariaLabel={t('harnessSwitch')}
            testId="app-settings-harness-switch"
            value={settings.enabled}
            onChange={(next) => void setEnabled(next)}
            options={[
              { value: true, label: t('on') },
              { value: false, label: t('off') },
            ]}
          />
        }
      />
      <SettingsRow
        settingId="harness-retention"
        testId="app-settings-harness-retention-row"
        label={t('harnessRetention')}
        caption={unsaved === 'retention' ? t('harnessUnsaved') : retentionCaption}
        captionTone={unsaved === 'retention' ? 'danger' : 'neutral'}
        control={
          <SegmentedControl
            ariaLabel={t('harnessRetention')}
            testId="app-settings-harness-retention"
            value={settings.retention}
            onChange={(next) => void setRetention(next)}
            options={RETENTIONS.map(([value, key]) => ({ value, label: t(key), testId: `app-settings-harness-retention-${value}` }))}
          />
        }
      />
    </>
  );
}
