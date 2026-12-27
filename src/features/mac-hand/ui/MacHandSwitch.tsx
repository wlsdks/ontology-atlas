import { useTranslations } from 'use-intl';

import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { Button } from '@/shared/ui';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { SettingsGroup, SettingsRow } from '@/shared/ui/settings/settings-rows';

import { lastStepBeforeOff, type HandState } from '../model/fold-hand-state';
import { useHandPress } from '../model/use-hand-press';
import { useIsNotKept } from '../model/use-is-not-kept';
import { useAppInSentence, useStepWords } from '../model/use-hand-words';
import { HandFailure } from './HandFailure';

/** Whether agents may use this Mac's apps at all, and what they did last before the person turned it off. */
export function MacHandSwitch({ state }: { state: HandState }) {
  const t = useTranslations('macHand.switch');
  const inSentence = useAppInSentence();
  const stepWords = useStepWords();
  const { press, pressing, failure } = useHandPress();
  const { isOn } = state.switch;
  const isNotKept = useIsNotKept(state.switch);
  const last = lastStepBeforeOff(state);
  const lastWords = last === null ? null
    : last.step.became === 'sent' || last.step.became === 'unknown' ? t('lastUnknown')
      : t('last', { app: inSentence(last.app).app, step: stepWords(last.step) });
  const caption = isOn ? t('onDetail') : lastWords === null ? t('offDetail') : t('offDetailAfter', { last: lastWords });
  const turn = (on: boolean) => void press('switch', () => (on ? offerAndPress('hand_turn_on', {}) : offerAndPress('hand_turn_off', {})));
  return (
    <div className="flex flex-col gap-2">
      <SettingsGroup>
        <SettingsRow
          testId="mac-hand-switch-row"
          label={t(isOn ? 'on' : 'off')}
          caption={caption}
          control={
            <SegmentedControl
              ariaLabel={t('on')}
              testId="mac-hand-switch"
              value={isOn}
              busy={pressing === 'switch'}
              onChange={turn}
              options={[{ value: true, label: t('turnedOn') }, { value: false, label: t('turnedOff') }]}
            />
          }
        />
        {!isNotKept ? null : (
          <SettingsRow
            testId="mac-hand-switch-not-kept"
            label={t(isOn ? 'onNotKept' : 'notKept')}
            caption={t(isOn ? 'onNotKeptDetail' : 'notKeptDetail')}
            captionTone="warning"
            control={<Button variant="outline" size="sm" data-testid="mac-hand-keep-off" onClick={() => turn(isOn)}>{t('turnOffAgain')}</Button>}
          />
        )}
      </SettingsGroup>
      <HandFailure sentence={failure} />
    </div>
  );
}
