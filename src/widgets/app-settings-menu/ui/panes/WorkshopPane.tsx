import { useTranslations } from 'use-intl';

import { DESTINATION_ICON } from '@/shared/config/destination-icon';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';

import {
  useFilePulseEnabled,
  useLoadReadEnabled,
  useSessionListReadEnabled,
  useSessionNamesEnabled,
  workshopArrangement,
  writeFilePulseRead,
  writeLoadRead,
  writeSessionListRead,
  writeSessionNamesRead,
  type WorkshopArrangement,
} from '@/shared/lib/preferences/work-status-preferences';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

import { SegmentSwitch, SettingsDoorRow, SettingsGroup, SettingsRow } from '../settings-primitives';

const ARRANGEMENTS: readonly WorkshopArrangement[] = ['folder', 'session'];

function ReadRow({
  settingId,
  read,
  on,
  onChange,
}: {
  settingId: string;
  read: 'sessions' | 'names' | 'pulse' | 'load';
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

/**
 * How the Workshop lays out its rooms and the reads it runs, as its own header switches set them,
 * under a door to the Workshop itself: a code folder's rail leaves it out (decision fa0dec3e).
 */
export function WorkshopPane({ onClose = () => {} }: { onClose?: () => void }) {
  const t = useTranslations('settingsGathered');
  const arrange = workshopArrangement.use();
  const sessions = useSessionListReadEnabled();
  const names = useSessionNamesEnabled();
  const pulse = useFilePulseEnabled();
  const load = useLoadReadEnabled();
  return (
    <div className="grid min-w-0 gap-6">
      <SettingsGroup testId="app-settings-workshop-open-group">
        <SettingsDoorRow
          settingId="workshop-open"
          testId="app-settings-workshop-open"
          label={t('workshop.openLabel')}
          caption={t('workshop.openCaption')}
          icon={DESTINATION_ICON.workStatus}
          address={DESTINATION_ADDRESS.workStatus}
          onLeave={onClose}
        />
      </SettingsGroup>
      <SettingsGroup label={t('workshop.arrangeGroup')} testId="app-settings-workshop-arrange-group">
        <SettingsRow
          settingId="workshop-arrange"
          testId="app-settings-workshop-arrange-row"
          label={t('workshop.arrangeLabel')}
          caption={t('workshop.arrangeCaption')}
          control={
            <SegmentedControl
              ariaLabel={t('workshop.arrangeLabel')}
              value={arrange}
              onChange={workshopArrangement.write}
              testId="app-settings-workshop-arrange"
              options={ARRANGEMENTS.map((choice) => ({
                value: choice,
                label: t(choice === 'folder' ? 'workshop.arrangeFolder' : 'workshop.arrangeSession'),
                testId: `app-settings-workshop-arrange-${choice}`,
              }))}
            />
          }
        />
      </SettingsGroup>
      <div className="grid min-w-0 gap-1.5">
        <SettingsGroup label={t('workshop.readsGroup')} testId="app-settings-workshop-reads-group">
          <ReadRow settingId="workshop-read-sessions" read="sessions" on={sessions} onChange={writeSessionListRead} />
          <ReadRow settingId="workshop-read-names" read="names" on={names} onChange={writeSessionNamesRead} />
          <ReadRow settingId="workshop-read-pulse" read="pulse" on={pulse} onChange={writeFilePulseRead} />
          <ReadRow settingId="workshop-read-load" read="load" on={load} onChange={writeLoadRead} />
        </SettingsGroup>
        <p className="text-body leading-body text-[color:var(--color-text-tertiary)]">{t('workshop.readsCaption')}</p>
      </div>
    </div>
  );
}
