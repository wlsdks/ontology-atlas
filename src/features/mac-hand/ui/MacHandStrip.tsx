import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';

import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { Button } from '@/shared/ui';
import { ComposerStop } from '@/shared/ui/agent-dock/chat-composer';

import type { HandAtWork } from '../contract';
import { useHandPress } from '../model/use-hand-press';
import { useElapsed, useWorkTitle } from '../model/use-hand-words';
import { AppIconAtWork } from './AppIcon';
import { AskMacos } from './AskMacos';
import { HAND_STRIP_CLASS } from './hand-strip-class';
import { HandFailure } from './HandFailure';
import { PermissionSteps } from './PermissionSteps';

function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export interface MacHandStripProps {
  work: HandAtWork;
  isListAddedTo: boolean;
  isStopping: boolean;
  /** The person has pressed Stop here, so its turn ends and nothing is left to go on with. */
  isTurnStopped: boolean;
  onStop: () => void;
  onGoOn: (send: boolean) => void;
}

/** Over the message box while an agent works in an app: which app, for how long, and the one Stop. */
export function MacHandStrip({ work, isListAddedTo, isStopping, isTurnStopped, onStop, onGoOn }: MacHandStripProps) {
  const t = useTranslations('macHandTalk');
  const elapsed = useElapsed();
  const now = useNow();
  const { press, pressing, failure } = useHandPress();
  const tRecord = useTranslations('macHandRecord');
  const { waits, steps, isStopped } = work;
  const title = useWorkTitle(work);
  const detail = isStopped ? t('atWork.stoppedDetail')
    : waits === 'front' ? t('front.detail')
    : waits === 'permission' ? t(steps.length === 0 ? 'permission.detail' : 'permission.begun')
      : waits === 'app-permission' ? t('permission.appDetail')
        : t('atWork.time', { elapsed: elapsed(now - Date.parse(work.beganAt)), last: elapsed(now - Date.parse(work.lastActAt)) });
  const goOn = async (whileInFront: boolean) => {
    const went = await press('go-on', () => offerAndPress('hand_go_on', { conversation: work.conversation, whileInFront }));
    if (went) onGoOn(went.did.send);
  };
  return (
    <section
      aria-label={title}
      data-testid="mac-hand-strip"
      data-waits={waits}
      data-stopped={isStopped || undefined}
      className={HAND_STRIP_CLASS}
    >
      <div className="flex items-center gap-3">
        <AppIconAtWork work={work} size="strip" />
        <div className="min-w-0 flex-1">
          <p className="break-keep text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{title}</p>
          <p className="break-keep text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">{detail}</p>
        </div>
        <ComposerStop label={t('stop')} testId="mac-hand-stop" isDisabled={isStopping} onStop={onStop} />
      </div>
      {waits === 'permission' ? <PermissionSteps isListAddedTo={isListAddedTo} /> : null}
      {waits === 'front' ? (
        <Button variant="outline" size="sm" className="w-fit" data-testid="mac-hand-go-on-in-front" busy={pressing === 'go-on'} onClick={() => void goOn(true)}>{t('front.goOn')}</Button>
      ) : waits === 'permission' || waits === 'app-permission' ? (
        <AskMacos isLoud={waits === 'permission'} />
      ) : null}
      {isStopped && !isTurnStopped ? (
        <Button variant="outline" size="sm" className="w-fit" data-testid="mac-hand-go-on" busy={pressing === 'go-on'} onClick={() => void goOn(false)}>{tRecord('goOn')}</Button>
      ) : null}
      <HandFailure sentence={failure} />
    </section>
  );
}
