import { useId, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { firstPress } from '@/shared/lib/first-press';
import { Button } from '@/shared/ui';

import type { HandAnswer, HandAsk } from '../contract';
import { useHandPress } from '../model/use-hand-press';
import { useParticle } from '../model/use-hand-words';
import { AppIcon } from './AppIcon';
import { HandFailure } from './HandFailure';

/** Only its chats have the hand, and what an agent reads goes to the company that makes its model. */
const MAKER = 'Claude';

const ANSWERS = ['refuse', 'always', 'this-conversation'] as const satisfies readonly HandAnswer[];
/** The same yes would not hold here: only this one request reads one app and presses in another. */
const ANSWERS_ACROSS_APPS = ['refuse', 'this-request'] as const satisfies readonly HandAnswer[];

const name = (words: ReactNode) => <strong className="font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{words}</strong>;

/** Asks the person before an agent may use an app they have not picked, or carry what it read from one app into another. */
export function MacHandAsk({ ask, onAnswered }: { ask: HandAsk; onAnswered: (answer: HandAnswer, send: boolean) => void }) {
  const t = useTranslations('macHandTalk');
  const particle = useParticle();
  const titleId = useId();
  const { press, pressing, failure } = useHandPress();
  const { app, agent, alsoRead } = ask;
  const answers = alsoRead ? ANSWERS_ACROSS_APPS : ANSWERS;
  const answer = async (choice: HandAnswer) => {
    const went = await press(choice, 'hand_ask_answer', { ask: ask.id, answer: choice });
    if (went) onAnswered(choice, went.did.send);
  };
  return (
    <section
      role="group"
      aria-labelledby={titleId}
      data-testid="mac-hand-ask"
      className="@container/ask flex min-h-0 flex-col gap-4 rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)] p-5"
    >
      <div className="flex shrink-0 items-center gap-3.5">
        <AppIcon app={app} size="card" />
        <div className="min-w-0">
          <h3 id={titleId} className="break-keep text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
            {alsoRead ? t('ask.also.title', { app: app.name }) : t('ask.title', { app: app.name, object: particle(app.name, 'object') })}
          </h3>
          <p className="mt-0.5 break-keep text-body leading-body text-[color:var(--color-text-secondary)]">
            {alsoRead ? t('ask.also.who', { agent, app: app.name, read: alsoRead.name, object: particle(alsoRead.name, 'object') }) : t('ask.who', { agent })}
          </p>
        </div>
      </div>
      {/* In a short window this scrolls, and the answers stay in reach. */}
      <ul className="atlas-scroll-quiet flex min-h-12 flex-col gap-2 overflow-y-auto border-t border-[color:var(--color-divider)] pt-4 break-keep text-body leading-body text-[color:var(--color-text-secondary)]">
        {alsoRead ? (
          <li>{t('ask.also.carries', { app: app.name, read: alsoRead.name, direction: particle(app.name, 'direction') })}</li>
        ) : (
          <>
            <li>{t.rich('ask.once', { name })}</li>
            <li>{t.rich('ask.always', { name })}</li>
            <li>{t('ask.real')}</li>
            <li>{t('ask.sends', { maker: MAKER })}</li>
          </>
        )}
      </ul>
      <HandFailure sentence={failure} />
      <div className={cn('grid shrink-0 gap-2 @max-[22rem]/ask:grid-cols-1', alsoRead ? 'grid-cols-2' : 'grid-cols-3')}>
        {answers.map((choice) => (
          <Button
            key={choice}
            variant={choice === answers.at(-1) ? 'primary' : 'outline'}
            data-testid={`mac-hand-ask-${choice}`}
            busy={pressing === choice}
            className="min-w-0 px-2"
            onClick={firstPress(() => void answer(choice))}
          >
            {t(`answer.${choice}`)}
          </Button>
        ))}
      </div>
      {alsoRead ? null : <p className="shrink-0 break-keep text-label leading-label text-[color:var(--color-text-tertiary)]">{t('ask.takeOff')}</p>}
    </section>
  );
}
