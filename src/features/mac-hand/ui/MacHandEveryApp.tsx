import { useTranslations } from 'use-intl';

import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { SettingsGroup, SettingsRow } from '@/shared/ui/settings/settings-rows';

import { useHandPress } from '../model/use-hand-press';
import { HandFailure } from './HandFailure';

/** One yes for every app that is neither shut nor needs a yes of its own. */
export function MacHandEveryApp({ isAllowed }: { isAllowed: boolean }) {
  const t = useTranslations('macHand');
  const { press, pressing, failure } = useHandPress();
  return (
    <div className="flex flex-col gap-2">
      <SettingsGroup>
        <SettingsRow
          testId="mac-hand-every-app-row"
          label={t('everyApp.label')}
          caption={t('everyApp.detail')}
          control={
            <SegmentedControl
              ariaLabel={t('everyApp.label')}
              testId="mac-hand-every-app"
              value={isAllowed}
              busy={pressing === 'every-app'}
              onChange={(allow) => void press('every-app', () => offerAndPress('hand_every_app_set', { isAllowed: allow }))}
              options={[{ value: true, label: t('switch.turnedOn') }, { value: false, label: t('switch.turnedOff') }]}
            />
          }
        />
      </SettingsGroup>
      <HandFailure sentence={failure} />
    </div>
  );
}
