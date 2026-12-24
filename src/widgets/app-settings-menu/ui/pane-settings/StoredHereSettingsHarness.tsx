import { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import {
  deleteHarnessImproveHistory,
  readHarnessImproveSettings,
  setHarnessImproveEnabled,
  setHarnessImproveRetention,
  subscribeHarnessImproveChanged,
  type HarnessImproveRetention,
  type HarnessImproveSettings,
} from '@/shared/lib/harness-improve/tauri-harness-improve';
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
  // null while the first read runs; `failed` once a read was refused.
  const [settings, setSettings] = useState<HarnessImproveSettings | 'failed' | null>(null);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [unsaved, setUnsaved] = useState<'enabled' | 'retention' | null>(null);

  const refresh = useCallback(
    () => readHarnessImproveSettings().then(setSettings, () => setSettings('failed')),
    [],
  );

  useEffect(() => {
    let current = true;
    const read = () => {
      void readHarnessImproveSettings().then(
        (next) => {
          if (current) setSettings(next);
        },
        () => {
          if (current) setSettings('failed');
        },
      );
    };
    read();
    // A check grows the history while Settings is open.
    const stop = subscribeHarnessImproveChanged(read);
    return () => {
      current = false;
      stop();
    };
  }, []);

  if (settings === null) return null;
  if (settings === 'failed') {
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

  // The row shows the choice at once; the read after the save shows what the app kept.
  const save = async (row: 'enabled' | 'retention', write: () => Promise<unknown>) => {
    setUnsaved(null);
    await write().catch(() => setUnsaved(row));
    await refresh();
  };
  const setEnabled = (next: boolean) => {
    setSettings({ ...settings, enabled: next });
    return save('enabled', () => setHarnessImproveEnabled(next));
  };
  const setRetention = (next: HarnessImproveRetention) => {
    setSettings({ ...settings, retention: next });
    return save('retention', () => setHarnessImproveRetention(next));
  };
  const remove = async () => {
    try {
      await deleteHarnessImproveHistory();
      setOutcome('deleted');
    } catch {
      setOutcome('failed');
    }
    await refresh();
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
        settingId="stored-here"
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
        settingId="stored-here"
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
