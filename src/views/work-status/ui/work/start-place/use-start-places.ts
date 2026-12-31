import { useMemo } from 'react';
import { useLocale } from 'use-intl';

import { useAskedMap, useOpenFolderManifest } from '@/entities/vault-session';
import { useLiveFact } from '@/shared/lib/live-fact/use-live-fact';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { startedWorkPlaces } from '@/shared/lib/started-work/tauri-started-work-link';

import type { StartPlace } from '../../../model/work/start-place';

const EVERY_MS = 60_000;

/** `none`: the open folder has no map of this project's code, or it is not known yet whether it has. */
export type StartPlaces = { is: 'none' } | { is: 'failed' } | { is: 'read'; places: readonly StartPlace[] };

/** The capabilities of the open map whose code lies in `project`, by name in the page's language. */
export function useStartPlaces(project: string, attempt: number): StartPlaces {
  const locale = useLocale();
  const map = useAskedMap();
  const { docs } = useOpenFolderManifest();
  const titles = useMemo(
    () => new Map(docs.filter(({ frontmatter }) => frontmatter.kind === 'capability').map((doc) => [doc.slug, resolveLocaleDisplayName(doc.frontmatter, locale, doc.title)])),
    [docs, locale],
  );
  const openId = map !== null && titles.size > 0 ? map.openId : null;
  const { value, hasFailed } = useLiveFact(openId === null ? null : { name: JSON.stringify(['start places', openId, attempt]), repository: project, everyMs: EVERY_MS }, async () => {
    const reply = await startedWorkPlaces(project, map!, [...titles.keys()]);
    if (reply.kind === 'failed') throw new Error(reply.failure.code);
    if (reply.value.kind === 'map-moved') throw new Error(reply.value.kind);
    return reply.value.kind === 'read' ? reply.value.places : [];
  });
  return useMemo(() => {
    if (value === undefined) return { is: hasFailed ? 'failed' : 'none' };
    const { compare } = new Intl.Collator(locale, { numeric: true });
    const places = value.map(({ slug, folder }) => ({ slug, folder, title: titles.get(slug) ?? slug }));
    return places.length === 0 ? { is: 'none' } : { is: 'read', places: places.sort((one, other) => compare(one.title, other.title)) };
  }, [value, hasFailed, titles, locale]);
}
