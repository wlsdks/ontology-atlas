import { useTranslations } from 'use-intl';

import { MeaningSetupPress, resume, sourceModelName, stop } from '@/features/vault-vectors';
import { vaultIndexPreference } from '@/shared/lib/vault-folder/vault-index/tauri-vault-index';
import { vaultVectorSource } from '@/shared/lib/vault-folder/vault-vectors/vault-vector-source';

import { SegmentSwitch, SettingsGroup, SettingsRow } from '../settings-primitives';

/**
 * The open folder's search by meaning: which model prepares it, chosen in the same dialog the Wiki
 * opens, and whether preparing keeps up with changed files. Per folder, so a reset to a default has
 * no meaning here: a choice is made by running a job, and Resume starts one again.
 */
export function MeaningSearchSettings({ rootPath }: { rootPath: string }) {
  const t = useTranslations('settingsGathered.meaning');
  const tGathered = useTranslations('settingsGathered');
  const indexOn = vaultIndexPreference.use() === 'on';
  const choice = vaultVectorSource.use(rootPath);
  const sourceCaption = !indexOn
    ? t('sourceIndexOff')
    : choice
      ? t('sourceUsed', { model: sourceModelName(choice.source) })
      : t('sourceNone');
  return (
    <SettingsGroup label={t('group')} testId="app-settings-meaning-group">
      <SettingsRow
        settingId="folder-meaning-source"
        testId="app-settings-meaning-source"
        label={t('sourceLabel')}
        caption={sourceCaption}
        captionTone={indexOn ? 'neutral' : 'warning'}
        control={
          indexOn ? (
            <MeaningSetupPress rootPath={rootPath} testId="app-settings-meaning-setup">
              {choice ? t('choose') : t('setUp')}
            </MeaningSetupPress>
          ) : null
        }
      />
      {indexOn ? (
        <SettingsRow
          settingId="folder-meaning-pause"
          testId="app-settings-meaning-pause"
          label={t('pauseLabel')}
          caption={!choice ? t('pauseNone') : choice.paused ? t('pausedCaption') : t('pauseOnCaption')}
          control={
            choice ? (
              <SegmentSwitch
                ariaLabel={t('pauseSearchLabel')}
                value={!choice.paused}
                onChange={(on) => void (on ? resume(rootPath) : stop(rootPath))}
                testId="app-settings-meaning-pause-switch"
                options={[
                  { value: true, label: tGathered('on') },
                  { value: false, label: t('pausing') },
                ]}
              />
            ) : null
          }
        />
      ) : null}
    </SettingsGroup>
  );
}
