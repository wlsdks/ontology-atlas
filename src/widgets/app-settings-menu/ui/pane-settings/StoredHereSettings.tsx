import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { forgetChoices, remove as removeVectors, removeModel, useVectorStatus } from '@/features/vault-vectors';
import { formatSize } from '@/shared/lib/format-size';
import { useLocalVaultState } from '@/entities/vault-session';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { vaultIndexPreference } from '@/shared/lib/preferences/vault-index-preference';
import {
  clearVaultIndex,
  syncVaultIndex,
  vaultIndexStatus,
} from '@/shared/lib/vault-folder/vault-index/tauri-vault-index';
import { useVaultIndexStatus } from '@/shared/lib/vault-folder/vault-index/use-vault-index-status';
import { probeVectors } from '@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors';
import { harnessImproveAvailable } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { SegmentSwitch, SettingsGroup, SettingsRow } from '../settings-primitives';
import { ArmedChip } from '@/shared/ui/controls/armed-chip';
import { StoredHereSettingsHarness } from './StoredHereSettingsHarness';
import { StoredHereSettingsPictures } from './StoredHereSettingsPictures';
import { formatStoredBytes } from './stored-bytes';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

type Outcome = 'deleted' | 'failed' | null;

function MeaningRow({ rootPath }: { rootPath: string }) {
  const t = useTranslations('settingsPrivacy.storedHere');
  const locale = useLocale();
  const status = useVectorStatus(rootPath);
  const [outcome, setOutcome] = useState<Outcome>(null);

  const caption = outcome === 'failed'
    ? t('meaningFailed')
    : outcome === 'deleted'
      ? t('meaningDeleted')
      : status === null
        ? t('sizeNotYet')
        : status.vectorsBytes === 0
          ? t('empty')
          : t('meaningSize', { size: formatSize(status.vectorsBytes, locale) });
  const deleteMeaning = async () => {
    setOutcome((await removeVectors(rootPath)) ? 'deleted' : 'failed');
  };

  return (
    <SettingsRow
      settingId="stored-here"
      testId="app-settings-vector-size"
      label={t('meaningLabel')}
      caption={caption}
      captionTone={outcome === 'failed' ? 'danger' : 'neutral'}
      control={
        status !== null && status.vectorsBytes > 0 ? (
          <ArmedChip label={t('delete')} armedLabel={t('deleteArmed')} onConfirm={deleteMeaning} testId="app-settings-vector-delete" />
        ) : null
      }
    />
  );
}

/**
 * The built-in model, whenever it holds anything on this computer: a finished model, or a
 * download that did not finish. It lives in the app's data folder, not beside any folder, so the
 * row stands with the index off and with no folder open.
 */
function ModelRow({ rootPath }: { rootPath: string | null }) {
  const t = useTranslations('settingsPrivacy.storedHere');
  const locale = useLocale();
  // `failed`: the probe was refused, so whether a model is stored is unknown, not "none".
  const [model, setModel] = useState<{ bytes: number; ready: boolean } | null | 'failed'>(null);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [read, setRead] = useState(0);

  useEffect(() => {
    let current = true;
    probeVectors(rootPath, null).then(
      (probe) => {
        if (!current) return;
        const bytes = probe?.builtin.modelBytes ?? 0;
        setModel(probe && bytes > 0 ? { bytes, ready: probe.builtin.onDisk } : null);
      },
      () => {
        if (current) setModel('failed');
      },
    );
    return () => {
      current = false;
    };
  }, [rootPath, read]);

  const deleteModel = async () => {
    const removed = await removeModel();
    setOutcome(removed ? 'deleted' : 'failed');
    setRead((count) => count + 1);
  };
  if (model === null && outcome === null) return null;
  const held = model === 'failed' ? null : model;
  const caption = outcome === 'failed'
    ? t('modelFailed')
    : model === 'failed'
      ? t('modelUnread')
      : outcome === 'deleted' && model === null
        ? t('modelDeleted')
        : held?.ready
          ? t('modelSize', { size: formatSize(held.bytes, locale) })
          : t('modelPartial', { size: formatSize(held?.bytes ?? 0, locale) });

  return (
    <SettingsRow
      settingId="stored-here"
      testId="app-settings-vector-model"
      label={t('modelLabel')}
      caption={caption}
      captionTone={outcome === 'failed' || model === 'failed' ? 'danger' : 'neutral'}
      control={
        held !== null ? (
          <ArmedChip label={t('delete')} armedLabel={t('deleteArmed')} onConfirm={deleteModel} testId="app-settings-vector-model-delete" />
        ) : null
      }
    />
  );
}

/**
 * What the installed app keeps beside the folders: the search index's size, a Delete, and the
 * switch that turns it off, this folder's search by meaning while the index is on, and the model
 * whenever it holds anything; the pictures of messages; in the app, Harness history. With a folder
 * open, size and Delete are that folder's; with none, every folder's. Off and Delete remove search
 * by meaning with the index, since its numbers live in the index's folder.
 */
export function StoredHereSettings() {
  const t = useTranslations('settingsPrivacy.storedHere');
  const locale = useLocale();
  const { handle } = useLocalVaultState('handle');
  const rootPath = handle ? getTauriVaultRootPath(handle) ?? null : null;
  const indexSwitch = vaultIndexPreference.use();
  const { read, show: showStatus } = useVaultIndexStatus(rootPath);
  const [outcome, setOutcome] = useState<Outcome>(null);

  // `show` takes a refused read's null as a failure, which the size row words.
  const refresh = () => vaultIndexStatus(rootPath).then(showStatus, (error: unknown) => {
    reportWebviewError('unhandledrejection', error);
    showStatus(null);
  });

  const on = indexSwitch === 'on';
  const setOn = async (next: boolean) => {
    vaultIndexPreference.write(next ? 'on' : 'off');
    setOutcome(null);
    try {
      if (rootPath !== null) await syncVaultIndex(rootPath, true);
      else if (!next) await clearVaultIndex(null);
      if (!next) await forgetChoices(null);
    } catch {
      // Turning search off deletes every index; one left in place must not read as gone.
      if (!next) setOutcome('failed');
    }
    await refresh();
  };
  const remove = async () => {
    try {
      await clearVaultIndex(rootPath);
      await forgetChoices(rootPath);
      setOutcome('deleted');
    } catch {
      setOutcome('failed');
    }
    await refresh();
  };

  const thisFolder = rootPath !== null;
  const sizeOf = () => {
    if (read.kind !== 'read') return t(read.kind === 'reading' ? 'sizeReading' : 'sizeUnread');
    const { status } = read;
    const bytes = thisFolder ? status.sizeBytes : status.allBytes;
    if (bytes === 0) return t('empty');
    const size = formatStoredBytes(bytes, locale);
    return thisFolder ? t('sizeThisFolder', { size }) : t('sizeAllFolders', { size, count: status.vaults });
  };
  // After a failed read something may be stored, so Delete stays.
  const mayHold = read.kind === 'failed' || (read.kind === 'read' && (thisFolder ? read.status.sizeBytes : read.status.allBytes) > 0);
  const sizeCaption = outcome === 'failed'
    ? t('failed')
    : !on
      ? t('offCaption')
      : outcome === 'deleted'
        ? t(thisFolder ? 'deletedThisFolder' : 'deletedAll')
        : sizeOf();

  return (
    <SettingsGroup label={t('title')} testId="app-settings-privacy-stored-here">
      <SettingsRow
        settingId="vault-index"
        testId="app-settings-vault-index-switch-row"
        label={t('switchLabel')}
        caption={t('switchCaption')}
        control={
          <SegmentSwitch
            ariaLabel={t('switchLabel')}
            testId="app-settings-vault-index-switch"
            value={on}
            onChange={(next) => void setOn(next)}
            options={[
              { value: true, label: t('on') },
              { value: false, label: t('off') },
            ]}
          />
        }
      />
      <SettingsRow
        settingId="stored-here"
        testId="app-settings-vault-index-size"
        label={t('sizeLabel')}
        caption={sizeCaption}
        captionTone={outcome === 'failed' || (on && outcome === null && read.kind === 'failed') ? 'danger' : 'neutral'}
        control={
          on && mayHold ? (
            <ArmedChip
              label={t('delete')}
              armedLabel={t('deleteArmed')}
              onConfirm={remove}
              testId="app-settings-vault-index-delete"
            />
          ) : null
        }
      />
      {on && rootPath !== null ? <MeaningRow rootPath={rootPath} /> : null}
      <ModelRow rootPath={rootPath} />
      <StoredHereSettingsPictures />
      {harnessImproveAvailable() ? <StoredHereSettingsHarness /> : null}
    </SettingsGroup>
  );
}
