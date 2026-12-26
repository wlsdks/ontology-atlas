import { useTranslations } from 'use-intl';

import { useHandState } from '../model/use-hand-state';

/** The seat above the composer: what the hand asks, does or waits for in this conversation. Draws nothing where the hand is not offered. */
export function MacHandStrip() {
  const t = useTranslations('macHandTalk');
  const state = useHandState();
  if (!state?.isOffered) return null;
  return <p>{t('title')}</p>;
}
