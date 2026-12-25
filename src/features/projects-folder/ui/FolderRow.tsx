import { useId, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { Project } from '@/shared/contract/projects-folder';
import { shownPath } from '@/shared/lib/projects-folder/shown-name';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import { TextPress } from '@/shared/ui/controls/text-press';
import { Checkbox } from '@/shared/ui/fields/checkbox';

import { workedAt } from '../model/arrange';
import { LINE, ProjectRow, ROW_LABEL, ROW_PRESS, RowWords, useWorkedAgo, type RowPresses } from './ProjectRow';

/** Many projects that stand in one folder, as one row: its tick takes them all, and it unfolds. */
export function FolderRow({ above, projects, presses }: { above: string; projects: readonly Project[]; presses: RowPresses }) {
  const t = useTranslations('projects.choose');
  const workedAgo = useWorkedAgo(presses.now);
  const [isOpen, setOpen] = useState(false);
  const insideId = useId();
  const name = shownPath(above);
  const here = projects.filter((project) => project.isHere);
  const chosen = here.filter(presses.isTicked).length;
  const latest = Math.max(...projects.map((project) => workedAt(project) ?? 0));
  return (
    <div data-testid="projects-folder-row" className="border-b border-[color:var(--color-divider)] last:border-b-0">
      <div className={`${LINE} border-b-0`}>
        <Checkbox
          className={ROW_LABEL}
          tone="quiet"
          label={<RowWords name={t('folder', { name })} line={t('folderLine', { count: projects.length, chosen })} worked={workedAgo(latest > 0 ? latest : null)} />}
          checked={here.length > 0 && chosen === here.length}
          disabled={here.length === 0}
          indeterminate={chosen > 0 && chosen < here.length}
          data-project-tick=""
          onChange={() => presses.onTick(projects, chosen < here.length)}
        />
        <TextPress className={ROW_PRESS} aria-expanded={isOpen} aria-controls={insideId} aria-label={t(isOpen ? 'foldName' : 'unfoldName', { name })} onClick={() => setOpen(!isOpen)}>
          {t(isOpen ? 'fold' : 'unfold')}
        </TextPress>
      </div>
      <RowDisclosure open={isOpen} id={insideId}>
        {projects.map((project) => <ProjectRow key={project.path} project={project} isInFolder presses={presses} />)}
      </RowDisclosure>
    </div>
  );
}
