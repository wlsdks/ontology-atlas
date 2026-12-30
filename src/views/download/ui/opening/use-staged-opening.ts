import { useMemo, type RefObject } from 'react';
import { useTranslations } from 'use-intl';
import type { StageScene } from '../../lib/scene/fetch-scene';
import type { Opening } from '../../lib/scene/openings';
import type { SceneText } from '../../lib/scene/scene';
import { fetchScene } from './scenes';

/** What fetches a drawn opening in the page's language, the same function until either changes. */
export function useStagedOpening(opening: Opening | null, text: RefObject<HTMLElement | null>): (() => Promise<StageScene>) | null {
  const t = useTranslations('download.openings');
  return useMemo(() => {
    if (!opening) return null;
    const read: SceneText = (key, values) => t(`${opening}.${key}` as Parameters<typeof t>[0], values);
    return () =>
      fetchScene(opening, {
        text: read,
        letters: Object.values(t.raw(opening) as Record<string, string>).join(''),
        // On a phone the words have no box of their own, and none stand over the stage.
        textBottom: (stage) => Math.max(0, (text.current?.getBoundingClientRect().bottom ?? 0) - stage.getBoundingClientRect().top),
      });
  }, [opening, t, text]);
}
