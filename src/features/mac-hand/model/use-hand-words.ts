import { useFormatter, useLocale, useTranslations } from 'use-intl';

import { elapsedParts } from '@/shared/lib/agent-activity/elapsed';
import { josa } from '@/shared/lib/locale-text/ko-josa';

import type { HandAtWork, PickRow } from '../contract';
import { appInSentence } from './app-in-sentence';

/** An app as every sentence of the hand names it, with its particles. */
export function useAppInSentence() {
  const locale = useLocale();
  return (app: { name: string }) => appInSentence(app.name, locale);
}

/** What goes on in the app an agent works in: that it works, or what it waits for. `pick` is the app's row on the list. */
export function useWorkTitle({ app, waits }: HandAtWork, pick: PickRow | null): string {
  const t = useTranslations('macHandTalk');
  const said = useAppInSentence()(app);
  if (waits === 'front') return t('front.title', { app: said.app, josa: said.object });
  if (waits !== 'permission') return t('atWork.title', { app: said.app });
  return pick?.permission === 'this-app-not' ? t('permission.missing', { app: said.app, josa: said.subject }) : t('permission.title');
}

/** The particle after a part or a text on the screen; empty in a language that has none. */
export function useParticle() {
  const locale = useLocale();
  return (word: string, kind: Parameters<typeof josa>[1]) => (locale === 'ko' ? josa(word, kind) : '');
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
