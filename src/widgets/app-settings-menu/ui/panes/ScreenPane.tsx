import { useTranslations } from 'use-intl';
import { LocaleSwitch } from '@/features/locale-switch';
import { isDesktopShell } from '@/shared/lib/desktop-shell/desktop-shell';
import { staysAfterClosing } from '@/shared/lib/desktop-shell/stays-after-closing';
import { CLOSING_CHOICES, closingPreference, type ClosingChoice } from '@/shared/lib/preferences/closing-preference';
import { LAUNCH_FOLDER_CHOICES, launchFolderPreference, type LaunchFolderChoice } from '@/shared/lib/preferences/launch-folder-preference';
import { useAudiencePlain } from '@/shared/lib/preferences/audience-preference';
import { RAIL_NAME_CHOICES, useRailNames, writeRailNames } from '@/shared/lib/preferences/rail-names';
import { TEXT_SIZES, useTextSize, writeTextSize } from '@/shared/lib/preferences/text-size';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { OpensWithMacRow } from '../pane-settings/OpensWithMacRow';
import { PlanUseRow } from '../pane-settings/PlanUseRow';
import {
  SegmentSwitch,
  SettingsGroup,
  SettingsRow,
} from '../settings-primitives';

export function ScreenPane({
  onLocaleSwitchStart,
}: {
  onClose: (returnFocus: boolean) => void;
  onLocaleSwitchStart: (locale: string) => void;
}) {
  const t = useTranslations('settingsScreen');
  const [audiencePlain, setAudiencePlain] = useAudiencePlain();
  const textSize = useTextSize();
  const railNames = useRailNames();
  const reducedMotion = usePrefersReducedMotion();
  const launchFolder = launchFolderPreference.use();
  const closing = closingPreference.use();
  const desktop = isDesktopShell();
  return (
    <SettingsGroup testId="app-settings-screen-group">
      <SettingsRow
        settingId="language"
        label={t('languageLabel')}
        control={<LocaleSwitch ownNames onSwitchStart={onLocaleSwitchStart} />}
      />
      {desktop ? (
        <SettingsRow
          settingId="launch-folder"
          testId="app-settings-launch-folder"
          label={t('launchLabel')}
          caption={t('launchCaption')}
          control={
            <SegmentedControl
              ariaLabel={t('launchLabel')}
              testId="app-settings-launch-folder-switch"
              value={launchFolder}
              onChange={(value) => launchFolderPreference.write(value as LaunchFolderChoice)}
              options={LAUNCH_FOLDER_CHOICES.map((choice) => ({
                value: choice,
                label: t(`launch.${choice}`),
                testId: `app-settings-launch-folder-${choice}`,
              }))}
            />
          }
        />
      ) : null}
      {desktop && staysAfterClosing() ? (
        <SettingsRow
          settingId="closing"
          testId="app-settings-closing"
          label={t('closingLabel')}
          caption={t('closingCaption')}
          control={
            <SegmentedControl
              ariaLabel={t('closingLabel')}
              testId="app-settings-closing-switch"
              value={closing}
              onChange={(value) => closingPreference.write(value as ClosingChoice)}
              options={CLOSING_CHOICES.map((choice) => ({
                value: choice,
                label: t(`closing.${choice}`),
                testId: `app-settings-closing-${choice}`,
              }))}
            />
          }
        />
      ) : null}
      {desktop && staysAfterClosing() ? <OpensWithMacRow /> : null}
      {desktop && staysAfterClosing() ? <PlanUseRow /> : null}
      <SettingsRow
        settingId="view-mode"
        label={t('viewModeLabel')}
        caption={t('viewModeCaption')}
        control={
          <SegmentSwitch
            ariaLabel={t('viewModeLabel')}
            testId="app-settings-view-mode"
            value={audiencePlain}
            onChange={setAudiencePlain}
            options={[
              { value: false, label: t('viewModeDev') },
              { value: true, label: t('viewModePlain') },
            ]}
          />
        }
      />
      <SettingsRow
        settingId="type-size"
        testId="app-settings-text-size"
        label={t('textSizeLabel')}
        caption={t('textSizeCaption')}
        control={
          <SegmentedControl
            ariaLabel={t('textSizeLabel')}
            testId="app-settings-text-size-switch"
            value={textSize}
            onChange={writeTextSize}
            options={TEXT_SIZES.map((size) => ({
              value: size,
              label: t(`textSize.${size}`),
              testId: `app-settings-text-size-${size}`,
            }))}
          />
        }
      />
      <SettingsRow
        settingId="rail-names"
        testId="app-settings-rail-names"
        label={t('railNamesLabel')}
        caption={t('railNamesCaption')}
        control={
          <SegmentedControl
            ariaLabel={t('railNamesLabel')}
            testId="app-settings-rail-names-switch"
            value={railNames}
            onChange={writeRailNames}
            options={RAIL_NAME_CHOICES.map((choice) => ({
              value: choice,
              label: t(`railNames.${choice}`),
              testId: `app-settings-rail-names-${choice}`,
            }))}
          />
        }
      />
      <SettingsRow
        settingId="motion"
        testId="app-settings-motion"
        label={t('motionLabel')}
        caption={t('motionCaptionApp')}
        control={
          <span className="text-label leading-label text-[color:var(--color-text-secondary)]">
            {reducedMotion ? t('motionReduced') : t('motionFull')}
          </span>
        }
      />
    </SettingsGroup>
  );
}
