import { useMemo, type RefObject } from 'react';
import { useMessages, useTranslations } from 'use-intl';
import type { Opening } from '../../lib/scene/openings';
import type { SceneText } from '../../lib/scene/scene';
import { fetchScene, type StageScene } from './scenes';

/** What fetches one opening in the page's language; the same function until either changes. */
export function useStagedOpening(opening: Opening | null, text?: RefObject<HTMLElement | null>): (() => Promise<StageScene>) | null {
  const t = useTranslations('download.openings');
  const { download } = useMessages() as { download: { openings: Record<Opening, Record<string, string>> } };
  return useMemo(() => {
    if (!opening) return null;
    const read: SceneText = (key, values) => t(`${opening}.${key}` as Parameters<typeof t>[0], values);
    return () =>
      fetchScene(opening, {
        text: read,
        letters: Object.values(download.openings[opening]).join(''),
        textBottom: (stage) => (text?.current ? text.current.getBoundingClientRect().bottom - stage.getBoundingClientRect().top : 0),
      });
  }, [download, opening, t, text]);
}
