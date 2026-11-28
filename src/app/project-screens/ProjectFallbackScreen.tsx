import { useMemo } from 'react';

import { resolveProjectFallbackRoute } from '@/entities/project';
import { stringifySearch } from '@/shared/lib/navigation/atlas-search';
import { ProjectDetailPage } from '@/views/project-detail';
import { ProjectEditorPage } from '@/views/project-editor';

/** A project's detail or editor, named by the query of the fallback address; the route sends an address that names none back to the list. */
export function ProjectFallbackScreen({ search }: { search: Record<string, unknown> }) {
  const query = stringifySearch(search).replace(/^\?/, '');
  const route = useMemo(() => resolveProjectFallbackRoute(query), [query]);

  if (!route) return null;

  if (route.mode === 'edit') {
    return <ProjectEditorPage mode="edit" slug={route.slug} returnTo={route.returnTo} savedNotice={route.savedNotice} />;
  }

  return <ProjectDetailPage slug={route.slug} initialProject={null} initialRelated={[]} />;
}
