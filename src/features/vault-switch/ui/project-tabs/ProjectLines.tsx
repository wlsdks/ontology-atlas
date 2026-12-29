import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import { menuRow, menuRowNote } from '@/shared/ui/surfaces/menu-surface';

import type { TabProject } from '../../model/ProjectTabsProvider';

export const projectRow = (active = false) => menuRow('app', { active, className: 'min-h-12' });

/** A project as a menu row says it: its name over its path. */
export function ProjectLines({ project }: { project: TabProject }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="truncate">{project.name}</span>
      <span title={project.path} className={`truncate ${menuRowNote('app')}`}>{displayFolderPath(project.path)}</span>
    </span>
  );
}
