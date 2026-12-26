import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';

import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { Button } from '@/shared/ui';
import { ComposerStop } from '@/shared/ui/agent-dock/chat-composer';

import type { HandAtWork, HandStep, PickRow } from '../contract';
import { useHandPress } from '../model/use-hand-press';
import { useAppInSentence, useElapsed, useParticle } from '../model/use-hand-words';
import { AppIcon } from './AppIcon';
import { HandFailure } from './HandFailure';

const STEPS_SHOWN = 3;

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
  /** The app's row on the list, for what macOS lets the hand do in it. */
  pick: PickRow | null;
  isStopping: boolean;
  onStop: () => void;
  onGoOn: (send: boolean) => void;
}

/** Over the message box while an agent works in an app: which app, for how long, its last steps, and the one Stop. */
export function MacHandStrip({ work, pick, isStopping, onStop, onGoOn }: MacHandStripProps) {
  const t = useTranslations('macHandTalk');
  const inSentence = useAppInSentence();
  const elapsed = useElapsed();
  const now = useNow();
  const { press, pressing, failure } = useHandPress();
  const { app, waits, steps } = work;
  const said = inSentence(app);
  const heading = {
    front: { title: t('front.title', { app: said.app, josa: said.object }), detail: t('front.detail') },
    permission: {
      title: pick?.permission === 'this-app-not' ? t('permission.missing', { app: said.app, josa: said.subject }) : t('permission.title'),
      detail: steps.length === 0 ? t('permission.detail') : t('permission.begun'),
    },
    working: {
      title: t('atWork.title', { app: said.app }),
      detail: t('atWork.time', { elapsed: elapsed(now - Date.parse(work.beganAt)), last: elapsed(now - Date.parse(work.lastActAt)) }),
    },
  }[waits === 'front' || waits === 'permission' ? waits : 'working'];
  const goOnInFront = async () => {
    const went = await press('go-on', () => offerAndPress('hand_go_on', { conversation: work.conversation, whileInFront: true }));
    if (went) onGoOn(went.did.send);
  };
  return (
    <section
      aria-label={t('atWork.title', { app: said.app })}
      data-testid="mac-hand-strip"
      data-waits={waits}
      className="-mx-[var(--card-pad)] -mt-[var(--card-pad)] mb-[var(--card-pad)] flex flex-col gap-3 rounded-t-card border-b border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] p-[var(--card-pad)]"
    >
      <div className="flex items-center gap-3">
        <AppIcon app={app} size="row" />
        <div className="min-w-0 flex-1">
          <p className="break-keep text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{heading.title}</p>
          <p className="break-keep text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">{heading.detail}</p>
        </div>
        <ComposerStop label={t('stop')} testId="mac-hand-stop" isDisabled={isStopping} onStop={onStop} />
      </div>
      {steps.length > 0 ? (
        <ol data-testid="mac-hand-steps" className="flex flex-col gap-1.5 text-body leading-body">
          {steps.slice(-STEPS_SHOWN).map((step) => <Step key={step.n} step={step} />)}
        </ol>
      ) : null}
      {waits === 'front' ? (
        <Button variant="outline" size="sm" className="w-fit" data-testid="mac-hand-go-on-in-front" busy={pressing === 'go-on'} onClick={() => void goOnInFront()}>{t('front.goOn')}</Button>
      ) : waits === 'permission' ? (
        <Button size="sm" className="w-fit" data-testid="mac-hand-permission-ask" busy={pressing === 'permission'} onClick={() => void press('permission', () => offerAndPress('hand_permission_ask', {}))}>{t('permission.ask')}</Button>
      ) : null}
      <HandFailure sentence={failure} />
    </section>
  );
}

function Step({ step }: { step: HandStep }) {
  const t = useTranslations('macHandTalk');
  const particle = useParticle();
  const { act, part, text, became, what } = step;
  const isTextSaid = act === 'write' && text !== null;
  return (
    <li className="grid grid-cols-[1.25rem_minmax(0,1fr)_minmax(0,1fr)] gap-x-2">
      <span className="tabular-nums text-[color:var(--color-text-tertiary)]">{step.n}</span>
      <span className="truncate text-[color:var(--color-text-primary)]">{isTextSaid ? t('step.write', { text }) : t(act === 'write' ? 'step.set' : `step.${act}`, { part })}</span>
      <span className="truncate text-[color:var(--color-text-secondary)]">
        {/* An act on its way has come to nothing yet. */}
        {became === 'sent' ? null : became === 'changed' && what !== null ? t('became.shows', { what, josa: particle(what, 'subject') }) : t(`became.${became}`)}
      </span>
    </li>
  );
}
