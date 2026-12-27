import { useTranslations } from 'use-intl';

import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { Button } from '@/shared/ui';

import { useHandPress } from '../model/use-hand-press';
import { HAND_STRIP_CLASS } from './hand-strip-class';
import { HandFailure } from './HandFailure';

/** Over the message box where the agent wanted an app and the person has turned the hand off. */
export function MacHandOff({ onTurnedOn }: { onTurnedOn: () => void }) {
  const t = useTranslations('macHandTalk.off');
  const { press, pressing, failure } = useHandPress();
  const turnOn = async () => {
    if (await press('on', () => offerAndPress('hand_turn_on', {}))) onTurnedOn();
  };
  return (
    <section aria-label={t('title')} data-testid="mac-hand-off" className={HAND_STRIP_CLASS}>
      <div className="flex items-center gap-3">
        <p role="status" className="min-w-0 flex-1 break-keep text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('title')}</p>
        <Button variant="outline" size="sm" data-testid="mac-hand-turn-on" busy={pressing === 'on'} onClick={() => void turnOn()}>{t('turnOn')}</Button>
      </div>
      <HandFailure sentence={failure} />
    </section>
  );
}
