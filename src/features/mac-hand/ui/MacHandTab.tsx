import { useTranslations } from 'use-intl';

import { useHandState } from '../model/use-hand-state';

/** The seat of the Mac apps a person lets agents use, on the Agents screen. Draws nothing where the hand is not offered. */
export function MacHandTab() {
  const t = useTranslations('macHand');
  const state = useHandState();
  if (!state?.isOffered) return null;
  return <p>{t('title')}</p>;
}
