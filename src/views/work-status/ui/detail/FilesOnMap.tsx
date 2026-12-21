import { useMemo } from 'react';
import { useTranslations } from 'use-intl';

import { useOpenFolderManifest } from '@/entities/vault-session';
import { useCitingCapabilities } from '@/features/vault-ontology';

/** Whether the open folder's map is of this repository, of another one, or missing. */
export type MapOfRepository = 'same' | 'other' | 'none';

const NO_PATHS: readonly string[] = [];
const NOTE_CLASS = 'text-body leading-body text-[color:var(--color-text-tertiary)]';
const PATH_CLASS = 'truncate font-mono text-body leading-body text-[color:var(--color-text-secondary)]';
const CONCEPT_CLASS = 'text-body leading-body text-[color:var(--color-text-primary)]';

function Paths({ paths }: { paths: readonly string[] }) {
  return (
    <ul className="grid">
      {paths.map(path => <li key={path} className={PATH_CLASS} title={path}>{path}</li>)}
    </ul>
  );
}

/**
 * The files an agent changed, under the concepts of the open map that cite them, then the rest.
 * With no map, or a map of another repository, the files stand alone and a line says why.
 */
export function FilesOnMap({ paths, map }: { paths: readonly string[]; map: MapOfRepository }) {
  const t = useTranslations('workStatus.onMap');
  const { docs } = useOpenFolderManifest();
  const asks = map === 'same' && docs.length > 0;
  const citing = useCitingCapabilities(asks ? paths : NO_PATHS, null);
  const groups = useMemo(() => {
    if (!asks || !citing) return null;
    const titles = new Map(docs.map(doc => [doc.slug, doc.title || doc.slug]));
    const bySlug = new Map<string, string[]>();
    const rest: string[] = [];
    for (const path of paths) {
      const slugs = citing.get(path) ?? [];
      if (slugs.length === 0) rest.push(path);
      for (const slug of slugs) bySlug.set(slug, [...(bySlug.get(slug) ?? []), path]);
    }
    return { concepts: [...bySlug.entries()].map(([slug, cited]) => ({ slug, title: titles.get(slug) ?? slug, paths: cited })), rest };
  }, [asks, citing, docs, paths]);
  if (map === 'other') return <><p className={NOTE_CLASS}>{t('otherRepository')}</p><Paths paths={paths} /></>;
  if (!asks) return <><p className={NOTE_CLASS}>{t('noMap')}</p><Paths paths={paths} /></>;
  if (!groups) return <Paths paths={paths} />;
  return (
    <div className="grid gap-2">
      {groups.concepts.map(concept => (
        <div key={concept.slug} className="grid">
          <p className={CONCEPT_CLASS}>{concept.title}</p>
          <Paths paths={concept.paths} />
        </div>
      ))}
      {groups.concepts.length === 0 ? <p className={NOTE_CLASS}>{t('none')}</p> : null}
      {groups.rest.length > 0 ? <Paths paths={groups.rest} /> : null}
    </div>
  );
}
