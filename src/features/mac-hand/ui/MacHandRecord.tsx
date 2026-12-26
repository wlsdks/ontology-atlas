import { useTranslations } from 'use-intl';

import { useHandState } from '../model/use-hand-state';

/** The seat of what the hand did in one turn, under its answer. Draws nothing where the hand is not offered. */
export function MacHandRecord() {
  const t = useTranslations('macHandRecord');
  const state = useHandState();
  if (!state?.isOffered) return null;
  return <p>{t('title')}</p>;
}
