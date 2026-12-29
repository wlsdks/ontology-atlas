import { useTranslations } from 'use-intl';

import {
  useFilePulseEnabled,
  useLoadReadEnabled,
  useSessionListReadEnabled,
  useSessionNamesEnabled,
  writeFilePulseRead,
  writeLoadRead,
  writeSessionListRead,
  writeSessionNamesRead,
} from '@/shared/lib/preferences/work-status-preferences';
import { useStepsReadEnabled, writeStepsRead } from '@/shared/lib/work-status/use-steps-read';
import { useWordsReadEnabled, writeWordsRead } from '@/shared/lib/work-status/use-words-read';

import { SegmentSwitch, SettingsGroup, SettingsRow } from '../settings-primitives';

function ReadRow({
  settingId,
  read,
  on,
  onChange,
}: {
  settingId: string;
  read: 'sessions' | 'names' | 'steps' | 'words' | 'pulse' | 'load';
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const t = useTranslations('settingsGathered');
  const label = t(`workshop.${read}.label`);
  return (
    <SettingsRow
      settingId={settingId}
      testId={`app-settings-workshop-${read}-row`}
      label={label}
      caption={t(`workshop.${read}.caption`)}
      control={
        <SegmentSwitch
          ariaLabel={label}
          value={on}
          onChange={onChange}
          testId={`app-settings-workshop-${read}`}
          options={[
            { value: true, label: t('on') },
            { value: false, label: t('off') },
          ]}
        />
      }
    />
  );
}

/** The reads Work runs, each beside the switch that stops it. */
export function WorkReadsSettings() {
  const t = useTranslations('settingsGathered');
  const sessions = useSessionListReadEnabled();
  const names = useSessionNamesEnabled();
  const pulse = useFilePulseEnabled();
  const load = useLoadReadEnabled();
  const steps = useStepsReadEnabled();
  const words = useWordsReadEnabled();
  return (
    <div className="grid min-w-0 gap-1.5">
      <SettingsGroup label={t('workshop.readsGroup')} testId="app-settings-workshop-reads-group">
        <ReadRow settingId="workshop-read-sessions" read="sessions" on={sessions} onChange={writeSessionListRead} />
        <ReadRow settingId="workshop-read-names" read="names" on={names} onChange={writeSessionNamesRead} />
        <ReadRow settingId="workshop-read-steps" read="steps" on={steps} onChange={writeStepsRead} />
        <ReadRow settingId="workshop-read-words" read="words" on={words} onChange={writeWordsRead} />
        <ReadRow settingId="workshop-read-pulse" read="pulse" on={pulse} onChange={writeFilePulseRead} />
        <ReadRow settingId="workshop-read-load" read="load" on={load} onChange={writeLoadRead} />
      </SettingsGroup>
      <p className="text-body leading-body text-[color:var(--color-text-tertiary)]">{t('workshop.readsCaption')}</p>
    </div>
  );
}
