import type { CutOffAct } from '@/shared/lib/acts/tauri-cut-off-acts';

import type { ForYouT } from './harness-text';

/**
 * What is said of a change without an ending: only that Atlas has no record of how it ended. An act with
 * sentences of its own has them under its name in `forYou.json`; any other, one Atlas no longer has
 * among them, is told in the general words.
 */
export function cutOffWords(t: ForYouT, { act, on, isOfANewerAtlas }: CutOffAct): { title: string; look: string; isOwn: boolean } {
  if (isOfANewerAtlas) return { title: t('cutOff.newer.title'), look: t('cutOff.newer.look'), isOwn: false };
  const title = `cutOff.act.${act}.title` as 'cutOff.act.work_status_cleanup.title';
  const look = `cutOff.act.${act}.look` as 'cutOff.act.work_status_cleanup.look';
  if (on !== null && t.has(title) && t.has(look)) return { title: t(title, { on }), look: t(look), isOwn: true };
  return { title: t('cutOff.title'), look: t('cutOff.look'), isOwn: false };
}
