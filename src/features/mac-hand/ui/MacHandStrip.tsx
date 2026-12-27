import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';

import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { Button } from '@/shared/ui';
import { ComposerStop } from '@/shared/ui/agent-dock/chat-composer';

import type { HandAtWork } from '../contract';
import { useHandPress } from '../model/use-hand-press';
import { useElapsed, useWorkTitle } from '../model/use-hand-words';
import { AppIconAtWork } from './AppIcon';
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
  onStop: () => void;
  onGoOn: (send: boolean) => void;
}

/** Over the message box while an agent works in an app: which app, for how long, and the one Stop. */
export function MacHandStrip({ work, isListAddedTo, isStopping, onStop, onGoOn }: MacHandStripProps) {
  const t = useTranslations('macHandTalk');
  const elapsed = useElapsed();
  const now = useNow();
  const { press, pressing, failure } = useHandPress();
  const { app, waits, steps } = work;
  const title = useWorkTitle(work);
  const detail = waits === 'front' ? t('front.detail')
    : waits === 'permission' ? t(steps.length === 0 ? 'permission.detail' : 'permission.begun')
      : waits === 'app-permission' ? t('permission.appDetail')
        : t('atWork.time', { elapsed: elapsed(now - Date.parse(work.beganAt)), last: elapsed(now - Date.parse(work.lastActAt)) });
  const goOnInFront = async () => {
    const went = await press('go-on', () => offerAndPress('hand_go_on', { conversation: work.conversation, whileInFront: true }));
    if (went) onGoOn(went.did.send);
  };
  return (
    <section
      aria-label={title}
      data-testid="mac-hand-strip"
      data-waits={waits}
      className="-mx-[var(--card-pad)] -mt-[var(--card-pad)] mb-[var(--card-pad)] flex flex-col gap-3 rounded-t-card border-b border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] p-[var(--card-pad)]"
    >
      <div className="flex items-center gap-3">
        <AppIconAtWork app={app} size="strip" />
        <div className="min-w-0 flex-1">
          <p className="break-keep text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{title}</p>
          <p className="break-keep text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">{detail}</p>
        </div>
        <ComposerStop label={t('stop')} testId="mac-hand-stop" isDisabled={isStopping} onStop={onStop} />
      </div>
      {waits === 'permission' ? <PermissionSteps isListAddedTo={isListAddedTo} /> : null}
      {waits === 'front' ? (
        <Button variant="outline" size="sm" className="w-fit" data-testid="mac-hand-go-on-in-front" busy={pressing === 'go-on'} onClick={() => void goOnInFront()}>{t('front.goOn')}</Button>
      ) : waits === 'permission' || waits === 'app-permission' ? (
        <Button size="sm" variant={waits === 'permission' ? undefined : 'outline'} className="w-fit" data-testid="mac-hand-permission-ask" busy={pressing === 'permission'} onClick={() => void press('permission', () => offerAndPress('hand_permission_ask', {}))}>{t('permission.ask')}</Button>
      ) : null}
      <HandFailure sentence={failure} />
    </section>
  );
}
