import { useFormatter, useTranslations } from 'use-intl';

import type { Project } from '@/shared/contract/projects-folder';
import { shownName } from '@/shared/lib/projects-folder/shown-name';
import { TextPress } from '@/shared/ui/controls/text-press';
import { Checkbox } from '@/shared/ui/fields/checkbox';

import { copyOf, workedAt } from '../model/arrange';

/** What a row reads and presses, beside its own project. */
export interface RowPresses {
  isTicked: (project: Project) => boolean;
  onTick: (projects: readonly Project[], isOn: boolean) => void;
  onOnly: (project: Project) => void;
  /** The name of the project at a path, for the line of its copies. */
  nameAt: (path: string) => string;
  /** The look goes on, so a line that is not there yet may still come. */
  isLooking: boolean;
  now: Date;
}

export const LINE = 'flex items-center gap-3 border-b border-[color:var(--color-divider)] last:border-b-0';
/** The whole of the row but its press at the end ticks it. */
export const ROW_LABEL = 'min-h-14 min-w-0 flex-1 gap-3 py-2';

export function RowWords({ name, line }: { name: string; line: string | null }) {
  const at = Math.max(0, name.length - 10);
  return (
    <span className="min-w-0 flex-1">
      <span title={name} className="flex min-w-0 text-body-lg font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
        <span className="min-w-0 truncate whitespace-pre">{name.slice(0, at)}</span>
        <span className="flex-none whitespace-pre">{name.slice(at)}</span>
      </span>
      {line === null ? (
        // As high as the line that comes, so no row moves.
        <span data-testid="project-line-waits" aria-hidden className="block text-body">
          <span className="inline-block h-2 w-36 rounded-micro bg-[color:var(--color-overlay-2)]" />
        </span>
      ) : (
        <span className="block break-keep text-body text-[color:var(--color-text-tertiary)]">{line}</span>
      )}
    </span>
  );
}

export function ProjectRow({ project, isInFolder = false, presses }: { project: Project; isInFolder?: boolean; presses: RowPresses }) {
  const t = useTranslations('projects.choose');
  const line = useProjectLine(presses);
  const name = shownName(project.name);
  return (
    <div className={isInFolder ? `${LINE} pl-7` : LINE} data-testid="project-row" data-path={project.path}>
      <Checkbox
        className={ROW_LABEL}
        tone="quiet"
        label={<RowWords name={name} line={line(project, isInFolder)} />}
        checked={presses.isTicked(project)}
        disabled={!project.isHere}
        data-project-tick=""
        onChange={(event) => presses.onTick([project], event.target.checked)}
      />
      {project.isHere ? (
        <TextPress aria-label={t('onlyName', { name })} onClick={() => presses.onOnly(project)}>{t('only')}</TextPress>
      ) : null}
    </div>
  );
}

/** The line under a name; `null` while it is still read. */
function useProjectLine({ nameAt, isLooking, now }: RowPresses) {
  const t = useTranslations('projects.choose');
  const format = useFormatter();
  return (project: Project, isInFolder: boolean): string | null => {
    const above = project.above === '' || isInFolder ? [] : [t('folder', { name: shownName(project.above) })];
    if (!project.isHere) return [...above, t('notHere')].join(' · ');
    const { facts } = project;
    if (facts.kind === 'not-read') return isLooking ? null : [...above, ...(project.hasGit ? [] : [t('noGit')])].join(' · ');
    const at = workedAt(project);
    const original = copyOf(project);
    return [
      ...above,
      ...(facts.language === null ? [] : [facts.language]),
      ...(at === null ? [] : [format.relativeTime(new Date(at), now)]),
      ...(facts.worked.kind === 'only-fetched' ? [t('onlyFetched')] : []),
      ...(original === null ? [] : [t('copyOf', { name: shownName(nameAt(original)) })]),
      ...(project.hasGit ? [] : [t('noGit')]),
      ...(facts.hasMap ? [t('hasMap')] : []),
      ...(project.worktrees === 0 ? [] : [t('worktrees', { count: project.worktrees })]),
    ].join(' · ');
  };
}
