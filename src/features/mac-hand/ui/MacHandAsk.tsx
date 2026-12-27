import { useId, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { cn } from '@/shared/lib/cn';
import { spelledOut } from '@/shared/lib/agent-chat/spelled-out';
import { firstPress } from '@/shared/lib/first-press';
import { Button } from '@/shared/ui';

import type { HandAnswer, HandAsk } from '../contract';
import { useHandPress } from '../model/use-hand-press';
import { useHandState } from '../model/use-hand-state';
import { useAppInSentence } from '../model/use-hand-words';
import { AppIcon } from './AppIcon';
import { HandFailure } from './HandFailure';

/** Only its chats have the hand, and what an agent reads goes to the company that makes its model. */
const MAKER = 'Claude';

const ANSWERS = ['refuse', 'always', 'this-conversation'] as const satisfies readonly HandAnswer[];
/** The same yes would not hold here: only this one request reads one app and presses in another. */
const ANSWERS_ACROSS_APPS = ['refuse', 'this-request'] as const satisfies readonly HandAnswer[];

const name = (words: ReactNode) => <strong className="font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{words}</strong>;

/** Asks the person before an agent may use an app they have not picked, or carry what it read from one app into another. */
export function MacHandAsk({ ask, asksEachAct, onAnswered }: { ask: HandAsk; asksEachAct: boolean; onAnswered: (answer: HandAnswer, send: boolean) => void }) {
  const t = useTranslations('macHandTalk');
  const inSentence = useAppInSentence();
  const titleId = useId();
  const isEveryAppAllowed = useHandState()?.everyApp.isAllowed === true;
  const { press, pressing, failure } = useHandPress();
  const { app, agent, alsoRead, unknownSignerPlace, runsCode } = ask;
  const said = inSentence(app);
  const read = alsoRead && inSentence(alsoRead);
  const answers = alsoRead ? ANSWERS_ACROSS_APPS : ANSWERS;
  const answer = async (choice: HandAnswer) => {
    const went = await press(choice, () => offerAndPress('hand_ask_answer', { ask: ask.id, answer: choice }));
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
            {read ? t('ask.also.title', { app: said.app }) : t('ask.title', { app: said.app, josa: said.object })}
          </h3>
          <p className="mt-0.5 break-keep text-body leading-body text-[color:var(--color-text-secondary)]">
            {read ? t('ask.also.who', { agent, app: said.app, read: read.app, josa: read.object }) : t('ask.who', { agent })}
          </p>
        </div>
      </div>
      {/* In a short window this scrolls, and the answers stay in reach. */}
      <ul className="atlas-scroll-quiet flex min-h-12 flex-col gap-2 overflow-y-auto border-t border-[color:var(--color-divider)] pt-4 break-keep text-body leading-body text-[color:var(--color-text-secondary)]">
        {unknownSignerPlace === null ? (
          // Any developer can call an app Notes; only Apple can sign one with this beginning.
          app.id.startsWith('com.apple.') ? null : <li data-testid="mac-hand-ask-id" className="wrap-anywhere">{t('ask.id', { id: spelledOut(app.id) })}</li>
        ) : (
          <li data-testid="mac-hand-ask-unknown-signer" className="wrap-anywhere text-[color:var(--color-text-primary)]">{t('ask.unknownSigner', { id: spelledOut(app.id), place: spelledOut(unknownSignerPlace) })}</li>
        )}
        {runsCode && !read ? <li data-testid="mac-hand-ask-runs-code" className="text-[color:var(--color-text-primary)]">{t('ask.runsCode')}</li> : null}
        {read ? (
          <li>{t('ask.also.carries', { app: said.app, read: read.app, josa: said.direction })}</li>
        ) : (
          <>
            <li>{t.rich('ask.once', { name })}</li>
            <li>{t.rich('ask.always', { name })}</li>
            <li>{t(asksEachAct ? 'ask.realAsked' : 'ask.real')}</li>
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
      {alsoRead ? null : <p className="shrink-0 break-keep text-label leading-label text-[color:var(--color-text-tertiary)]">{t(isEveryAppAllowed || runsCode || unknownSignerPlace !== null ? 'ask.takeOff' : 'ask.takeOffOrAllowAll')}</p>}
    </section>
  );
}
