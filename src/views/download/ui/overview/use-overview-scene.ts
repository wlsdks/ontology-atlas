import { useMemo, type RefObject } from 'react';
import { useTranslations } from 'use-intl';
import { fetchStaged } from '../../lib/scene/fetch-scene';
import type { SceneText } from '../../lib/scene/scene';
import { useScene } from '../opening/use-scene';
import { SCENES, type SceneName } from './scene-list';
import { useNear } from './use-near';

/** The share of a stage that must be on the screen before its scene plays. */
const SHARE_SEEN = 0.5;

/** Fetches a part's scene when it comes near the screen, stages it in the page's language and plays it. */
export function useOverviewScene(name: SceneName, stage: RefObject<HTMLElement | null>, words: RefObject<HTMLElement | null>) {
  const t = useTranslations('overview.scenes');
  const near = useNear(stage);
  const staged = useMemo(() => {
    if (!near) return null;
    const text: SceneText = (key, values) => t(`${name}.${key}` as Parameters<typeof t>[0], values);
    return () =>
      fetchStaged(SCENES[name], {
        text,
        letters: Object.values(t.raw(name) as Record<string, string>).join(''),
        textBottom: (host) => (words.current ? words.current.getBoundingClientRect().bottom - host.getBoundingClientRect().top : 0),
        textRight: (host) => (words.current ? words.current.getBoundingClientRect().right - host.getBoundingClientRect().left : 0),
      });
  }, [name, near, t, words]);
  return useScene(stage, staged, SHARE_SEEN);
}
