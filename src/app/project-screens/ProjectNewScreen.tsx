import { ProjectEditorPage } from '@/views/project-editor';

import type { ProjectNewSearch } from './project-new-search';

/** The editor on a blank project, or on a copy of one, as the query names it. */
export function ProjectNewScreen({ search }: { search: ProjectNewSearch }) {
  const { from: duplicateFromSlug, category: initialCategoryId, status: initialStatusId, returnTo } = search;

  return (
    <ProjectEditorPage
      key={`${duplicateFromSlug ?? '__new__'}:${initialCategoryId ?? ''}:${initialStatusId ?? ''}:${returnTo ?? ''}`}
      mode="create"
      duplicateFromSlug={duplicateFromSlug}
      initialCategoryId={initialCategoryId}
      initialStatusId={initialStatusId}
      returnTo={returnTo}
    />
  );
}
