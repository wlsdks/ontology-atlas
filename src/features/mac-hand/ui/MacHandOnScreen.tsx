import { useTranslations } from 'use-intl';

import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { SettingsGroup, SettingsRow } from '@/shared/ui/settings/settings-rows';

import type { HandState } from '../model/fold-hand-state';
import { useHandPress } from '../model/use-hand-press';
import { HandFailure } from './HandFailure';

/** Whether the small window that turns the hand off stands on the screen. It says of the keys only while they work. */
export function MacHandOnScreen({ control: { isShown, hasKeys } }: Pick<HandState, 'control'>) {
  const t = useTranslations('macHand.onScreen');
  const { press, pressing, failure } = useHandPress();
  return (
    <div className="flex flex-col gap-2">
      <SettingsGroup>
        <SettingsRow
          testId="mac-hand-on-screen-row"
          label={t('label')}
          caption={hasKeys ? `${t('detail')} ${t('keys')}` : t('detail')}
          control={
            <SegmentedControl
              ariaLabel={t('label')}
              testId="mac-hand-on-screen"
              value={isShown}
              busy={pressing === 'on-screen'}
              onChange={(shown) => void press('on-screen', () => offerAndPress('hand_control_set', { isShown: shown }))}
              options={[{ value: true, label: t('shown') }, { value: false, label: t('hidden') }]}
            />
          }
        />
      </SettingsGroup>
      <HandFailure sentence={failure} />
    </div>
  );
}
