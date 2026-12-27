import { useFormatter, useLocale, useTranslations } from 'use-intl';

import { elapsedParts } from '@/shared/lib/agent-activity/elapsed';
import { spelledOutInProse } from '@/shared/lib/agent-chat/spelled-out';
import { josa } from '@/shared/lib/locale-text/ko-josa';

import type { HandAtWork, HandStep } from '../contract';
import { appInSentence } from './app-in-sentence';

/** An app as every sentence of the hand names it, with its particles. */
export function useAppInSentence() {
  const locale = useLocale();
  return (app: { name: string }) => appInSentence(app.name, locale);
}

/** What goes on in the app an agent works in: that it works, was stopped, or what it waits for. */
export function useWorkTitle({ app, waits, isStopped }: HandAtWork): string {
  const t = useTranslations('macHandTalk');
  const said = useAppInSentence()(app);
  if (isStopped) return t('atWork.stopped', { app: said.app });
  if (waits === 'person') return t('atWork.asks', { app: said.app });
  if (waits === 'front') return t('front.title', { app: said.app, josa: said.object });
  if (waits === 'app-permission') return t('permission.missing', { app: said.app, josa: said.object });
  return waits === 'permission' ? t('permission.title') : t('atWork.title', { app: said.app });
}

/** The particle after a part or a text on the screen; empty in a language that has none. */
export function useParticle() {
  const locale = useLocale();
  return (word: string, kind: Parameters<typeof josa>[1]) => (locale === 'ko' ? josa(word, kind) : '');
}

/** What was done in one step, as a sentence of its own. */
export function useStepWords() {
  const t = useTranslations('macHandTalk.step');
  const particle = useParticle();
  return (step: HandStep) => {
    const { act } = step;
    const part = spelledOutInProse(step.part);
    if (act !== 'write') return t(act, { part, josa: particle(part, 'object') });
    if (step.text === null) return t('set', { part, josa: particle(part, 'object') });
    const text = spelledOutInProse(step.text);
    return t('write', { text, josa: particle(text, 'object') });
  };
}

/** A clock time as the reader writes it, `2:14 PM`. */
export function useTimeOfDay() {
  const format = useFormatter();
  return (moment: string) => format.dateTime(new Date(moment), { hour: 'numeric', minute: '2-digit' });
}

/** `19s`, `3m 20s`. */
export function useElapsed() {
  const t = useTranslations('macHandTalk.elapsed');
  return (ms: number) => {
    const { hours, minutes, seconds } = elapsedParts(Math.max(0, ms));
    if (hours > 0) return t('hours', { hours, minutes });
    return minutes > 0 ? t('minutes', { minutes, seconds }) : t('seconds', { seconds });
  };
}
