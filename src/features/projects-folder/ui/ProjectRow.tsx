import { useFormatter, useTranslations } from 'use-intl';

import type { Project } from '@/shared/contract/projects-folder';
import { shownName, shownPath } from '@/shared/lib/projects-folder/shown-name';
import { TextPress } from '@/shared/ui/controls/text-press';
import { Checkbox } from '@/shared/ui/fields/checkbox';
import { MiddleCutName } from '@/shared/ui/middle-cut-name/middle-cut-name';

import { copyOf, DAY_MS, workedAt } from '../model/arrange';

/** What a row reads and presses, beside its own project. */
export interface RowPresses {
  isTicked: (project: Project) => boolean;
  onTick: (projects: readonly Project[], isOn: boolean) => void;
  onOnly: (project: Project) => void;
  /** Where the project at a path stands in the picked folder, for the line of its copies. */
  placeAt: (path: string) => string;
  /** The look goes on, so a line that is not there yet may still come. */
  isLooking: boolean;
  now: Date;
}

export const LINE = 'group/row flex items-center gap-3 border-b border-[color:var(--color-divider)] last:border-b-0';
/** The whole of the row but its press at the end ticks it. Every row is as high as any other. */
export const ROW_LABEL = 'h-14 min-w-0 flex-1 gap-3';
/** The same press on every row: it stands back until its row is the one. */
export const ROW_PRESS = 'text-[color:var(--color-text-tertiary)] group-hover/row:text-[color:var(--color-text-primary)] focus-visible:text-[color:var(--color-text-primary)]';

/** `worked` stands in a column of its own, as the list is in its order. `waits` while more is still read. */
export function RowWords({ name, line, worked, waits = false }: { name: string; line: string; worked: string | null; waits?: boolean }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3">
      <span className="min-w-0 flex-1">
        <MiddleCutName path={name} keepEnd={10} wholeUpTo={24} testId="project-name" className="text-body-lg font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)] [&>*]:whitespace-pre" />
        <span title={line} className="flex min-w-0 items-center text-body text-[color:var(--color-text-tertiary)]">
          {line === '' ? null : <span className="mr-2 min-w-0 truncate">{line}</span>}
          {/* As high as the words that come, so no row moves. */}
          <span aria-hidden className="w-0">{'\u00A0'}</span>
          {waits ? <span data-testid="project-line-waits" aria-hidden className="h-2 w-24 flex-none rounded-micro bg-[color:var(--color-overlay-2)]" /> : null}
        </span>
      </span>
      {worked === null ? null : <span className="flex-none text-right text-body tabular-nums text-[color:var(--color-text-tertiary)]">{worked}</span>}
    </span>
  );
}

export function ProjectRow({ project, isInFolder = false, presses }: { project: Project; isInFolder?: boolean; presses: RowPresses }) {
  const t = useTranslations('projects.choose');
  const lineOf = useProjectLine(presses);
  const workedAgo = useWorkedAgo(presses.now);
  const name = shownName(project.name);
  return (
    <div className={isInFolder ? `${LINE} pl-7` : LINE} data-testid="project-row" data-path={project.path}>
      <Checkbox
        className={ROW_LABEL}
        tone="quiet"
        label={<RowWords name={name} line={lineOf(project, isInFolder)} worked={workedAgo(workedAt(project))} waits={presses.isLooking && project.isHere && project.facts.kind === 'not-read'} />}
        checked={presses.isTicked(project)}
        disabled={!project.isHere}
        data-project-tick=""
        onChange={(event) => presses.onTick([project], event.target.checked)}
      />
      {project.isHere ? (
        <TextPress className={ROW_PRESS} aria-label={t('onlyName', { name })} onClick={() => presses.onOnly(project)}>{t('only')}</TextPress>
      ) : null}
    </div>
  );
}

/** In days up to two months, so a row never says "last month" on the other side of the 30-day line. */
export function useWorkedAgo(now: Date) {
  const format = useFormatter();
  return (at: number | null): string | null => {
    if (at === null) return null;
    const age = now.getTime() - at;
    return format.relativeTime(new Date(at), age >= DAY_MS && age < 60 * DAY_MS ? { now, unit: 'day' } : { now });
  };
}

/** The line under a name: what is known of the project so far, beside when it was worked on. */
function useProjectLine({ placeAt }: RowPresses) {
  const t = useTranslations('projects.choose');
  return (project: Project, isInFolder: boolean): string => {
    const above = project.above === '' || isInFolder ? [] : [t('folder', { name: shownPath(project.above) })];
    if (!project.isHere) return [t('notHere'), ...above].join(' · ');
    const { facts } = project;
    const noGit = project.hasGit ? [] : [t('noGit')];
    if (facts.kind === 'not-read') return [...noGit, ...above].join(' · ');
    const original = copyOf(project);
    return [
      ...(facts.language === null ? [] : [facts.language]),
      ...(original === null ? [] : [t('copyOf', { name: shownPath(placeAt(original)) })]),
      ...above,
      ...(facts.worked.kind === 'only-fetched' ? [t('onlyFetched')] : []),
      ...noGit,
      ...(facts.hasMap ? [t('hasMap')] : []),
      ...(project.worktrees === 0 ? [] : [t('worktrees', { count: project.worktrees })]),
    ].join(' · ');
  };
}
