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

import { ArmedChip, SegmentSwitch, SettingsRow } from '../settings-primitives';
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
 * a failed settings read shows nothing rather than a guess.
 */
export function StoredHereSettingsHarness() {
  const t = useTranslations('settingsPrivacy.storedHere');
  const locale = useLocale();
  const [settings, setSettings] = useState<HarnessImproveSettings | null>(null);
  const [outcome, setOutcome] = useState<Outcome>(null);

  const refresh = useCallback(async () => {
    setSettings(await readHarnessImproveSettings().catch(() => null));
  }, []);

  useEffect(() => {
    let current = true;
    const read = () => {
      void readHarnessImproveSettings()
        .catch(() => null)
        .then((next) => {
          if (current) setSettings(next);
        });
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

  const setEnabled = async (next: boolean) => {
    setSettings({ ...settings, enabled: next });
    await setHarnessImproveEnabled(next).catch(() => undefined);
    await refresh();
  };
  const setRetention = async (next: HarnessImproveRetention) => {
    setSettings({ ...settings, retention: next });
    await setHarnessImproveRetention(next).catch(() => undefined);
    await refresh();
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
        caption={t('harnessCaption')}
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
        caption={retentionCaption}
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
