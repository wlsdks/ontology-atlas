import { useTranslations } from 'use-intl';

import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { Button } from '@/shared/ui';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { SettingsGroup, SettingsRow } from '@/shared/ui/settings/settings-rows';

import type { HandState } from '../model/fold-hand-state';
import { useHandPress } from '../model/use-hand-press';
import { useIsNotKept } from '../model/use-is-not-kept';
import { HandFailure } from './HandFailure';

/** One yes for every app that is neither shut nor needs a yes of its own. */
export function MacHandEveryApp({ everyApp }: Pick<HandState, 'everyApp'>) {
  const t = useTranslations('macHand');
  const { press, pressing, failure } = useHandPress();
  const isNotKept = useIsNotKept(everyApp);
  const turn = (on: boolean) => void press('every-app', () => (on ? offerAndPress('hand_every_app_on', {}) : offerAndPress('hand_every_app_off', {})));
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
              value={everyApp.isAllowed}
              busy={pressing === 'every-app'}
              onChange={turn}
              options={[{ value: true, label: t('switch.turnedOn') }, { value: false, label: t('switch.turnedOff') }]}
            />
          }
        />
        {isNotKept && !everyApp.isAllowed ? (
          <SettingsRow
            testId="mac-hand-every-app-not-kept"
            label={t('switch.notKept')}
            caption={t('switch.notKeptDetail')}
            captionTone="warning"
            control={<Button variant="outline" size="sm" data-testid="mac-hand-every-app-keep-off" onClick={() => turn(false)}>{t('switch.turnOffAgain')}</Button>}
          />
        ) : null}
      </SettingsGroup>
      <HandFailure sentence={failure} />
    </div>
  );
}
