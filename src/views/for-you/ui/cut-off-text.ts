import type { useTranslations } from 'use-intl';

import type { CutOffAct } from '@/shared/lib/acts/tauri-cut-off-acts';

import { cutOffWhere } from '../model/for-you-row-address';

export type ForYouT = ReturnType<typeof useTranslations<'forYou'>>;

/**
 * What is said of a change without an ending: only that Atlas has no record of how it ended. An act with
 * sentences of its own has them under its name in `forYou.json`; any other, one Atlas no longer has
 * among them, is told in the general words. One of another folder leads there instead.
 */
export function cutOffWords(t: ForYouT, cutOff: CutOffAct): { title: string; look: string; isOwn: boolean } {
  const { act, on, isOfANewerAtlas } = cutOff;
  if (isOfANewerAtlas) return { title: t('cutOff.newer.title'), look: t('cutOff.newer.look'), isOwn: false };
  const { screen, place } = cutOffWhere(cutOff);
  const title = `cutOff.act.${act}.title` as 'cutOff.act.work_status_cleanup.title';
  const look = `cutOff.act.${act}.look` as 'cutOff.act.work_status_cleanup.look';
  if ((on !== null || screen) && t.has(title) && t.has(look)) return { title: t(title, { on: on ?? '' }), look: place === 'here' ? t(look) : t(`cutOff.${place}`), isOwn: true };
  return { title: t('cutOff.title'), look: t(place === 'here' ? 'cutOff.look' : `cutOff.${place}`), isOwn: false };
}
