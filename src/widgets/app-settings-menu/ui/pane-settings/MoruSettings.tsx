import { useTranslations } from 'use-intl';

import { cellSheetUrl, MORU_BODY, MoruFace, moruRestMovesPreference, moruSizeOf } from '@/features/moru';
import { cn } from '@/shared/lib/cn';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import { controlClass } from '@/shared/ui/control-class';

import { MORU_ON_SCREEN_CHOICES, useMoruOnScreen, writeMoruOnScreen, type MoruOnScreen } from '../../model/moru-on-screen';
import { SegmentSwitch, SettingChangedMark, SettingResetButton, SettingsGroup, SettingsRow } from '../settings-primitives';

const GROUND_FROM_FOOT_PX = 35;

/** He as the screen draws him: his face in the toolbar's button, or standing at his own size. */
function MoruStill({ choice }: { choice: MoruOnScreen }) {
  const t = useTranslations('moru');
  if (choice === 'faceOnly') {
    return (
      <span className="absolute inset-x-0 top-6 flex justify-center">
        <span className="flex h-[var(--chrome-tile-size)] items-center gap-1 rounded-[var(--chrome-radius)] border border-[color:var(--chrome-border)] pr-2.5 pl-1 text-body text-[color:var(--color-text-secondary)]">
          <MoruFace face="portrait" />
          {t('label')}
        </span>
      </span>
    );
  }
  const size = moruSizeOf(choice);
  return (
    <>
      <span
        className="absolute left-1/2 -translate-x-1/2"
        style={{ width: size, height: size, bottom: GROUND_FROM_FOOT_PX + 1 - (size - MORU_BODY[size].feet.y) }}
      >
        {size === 32 ? (
          <MoruFace face="portrait" />
        ) : (
          <span
            className="block bg-no-repeat [image-rendering:pixelated]"
            style={{ width: size, height: size, backgroundImage: `url(${cellSheetUrl('blink', size)})` }}
          />
        )}
      </span>
      <span className="absolute inset-x-5 h-px bg-[color:var(--color-divider)]" style={{ bottom: GROUND_FROM_FOOT_PX }} />
    </>
  );
}

function MoruOnScreenPicker() {
  const t = useTranslations('settingsScreen.moru');
  const value = useMoruOnScreen();
  const group = useRovingRadioGroup({ value, values: MORU_ON_SCREEN_CHOICES, onChange: writeMoruOnScreen });
  return (
    <div className="px-4 pt-3 pb-3.5" data-testid="app-settings-moru-on-screen" data-setting-id="moru-on-screen">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <p className="flex flex-wrap items-center gap-x-2 text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
          {t('onScreenLabel')}
          <SettingChangedMark settingId="moru-on-screen" />
        </p>
        <SettingResetButton settingId="moru-on-screen" label={t('onScreenLabel')} />
      </div>
      <div {...group.groupProps} aria-label={t('onScreenLabel')} className="mt-2.5 grid grid-cols-4 gap-2">
        {MORU_ON_SCREEN_CHOICES.map((choice, index) => {
          const isChosen = choice === value;
          return (
            <button
              key={choice}
              {...group.itemProps(index)}
              type="button"
              data-testid={`app-settings-moru-${choice}`}
              className={controlClass({
                shape: 'tile',
                size: 'md',
                className: cn(
                  'relative h-31 w-full overflow-hidden rounded-card focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
                  isChosen
                    ? 'border-[color:var(--color-indigo-accent)] bg-[color:var(--color-overlay-2)]'
                    : 'border-[color:var(--color-border-soft)] hover:border-[color:var(--color-border-strong)]',
                ),
              })}
            >
              <span aria-hidden>
                <MoruStill choice={choice} />
              </span>
              <span
                className={cn(
                  'absolute inset-x-0 bottom-2 text-center text-body leading-body',
                  isChosen ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]',
                )}
              >
                {t(`onScreen.${choice}`)}
              </span>
            </button>
          );
        })}
      </div>
      {value === 'large' ? <p className="mt-2.5 text-label text-[color:var(--color-text-tertiary)]">{t('largeCaption')}</p> : null}
    </div>
  );
}

export function MoruSettings() {
  const t = useTranslations('settingsScreen.moru');
  const tMenu = useTranslations('nav.settingsMenu');
  return (
    <SettingsGroup label={t('group')} testId="app-settings-moru-group">
      <MoruOnScreenPicker />
      <SettingsRow
        settingId="moru-rest-moves"
        testId="app-settings-moru-rest-moves"
        label={t('restMovesLabel')}
        caption={t('restMovesCaption')}
        control={
          <SegmentSwitch
            ariaLabel={t('restMovesLabel')}
            testId="app-settings-moru-rest-moves-switch"
            value={moruRestMovesPreference.use()}
            onChange={moruRestMovesPreference.write}
            options={[
              { value: true, label: tMenu('toggleOn') },
              { value: false, label: tMenu('toggleOff') },
            ]}
          />
        }
      />
    </SettingsGroup>
  );
}
