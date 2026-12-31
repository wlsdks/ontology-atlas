import { useEffect, useMemo, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { reportOnOff } from '@/shared/lib/preferences/report-preference';
import { ticketOnOff } from '@/shared/lib/preferences/ticket-preference';
import { startNewTasksOver, useProjectsWithSettings, useToldChoices } from '@/shared/lib/started-work/new-task-choices';
import { showNewTaskSettingsFile } from '@/shared/lib/started-work/tauri-started-work-link';
import { Button } from '@/shared/ui/controls/button';
import { Select } from '@/shared/ui/fields/select';
import { OnOffSettingsRow } from '@/shared/ui/settings/on-off-settings-row';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { showProject, useFollowNewTaskProjects, useShownProjects } from '../../model/new-task-project';
import { forgetNotKept, useShownChoices } from '../../model/new-task-values';
import { useStartExample } from '../../model/use-start-example';
import { SETTINGS_ARRIVING_ATTRIBUTE } from '../FeatureSettings';
import { NEW_TASK_FILE_WHY, NewTaskSteps } from '../pane-settings/NewTaskSteps';

const HEADING = 'text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';

/** Mounted with the sheet, so that the count of changed settings knows the project before its pane is opened. */
export function FollowNewTaskProjects() {
  useFollowNewTaskProjects();
  return null;
}

/** Said in the pane's head while the file cannot be read; where it is damaged, one press begins it anew. */
export function NewTaskFileNote() {
  const t = useTranslations('settingsGathered.kept');
  const { shown } = useShownProjects();
  const choices = useShownChoices();
  const [isRefused, setIsRefused] = useState(false);
  if (shown === null || choices === null || choices.file === 'read') return null;
  const isDamaged = choices.file === 'damaged';
  const startOver = async () => {
    setIsRefused(false);
    setIsRefused(!(await startNewTasksOver(shown.path)));
  };
  return (
    <div data-testid="new-task-file-note" className="mt-1 grid justify-items-start gap-2 text-body text-[color:var(--color-text-primary)]">
      <p id={NEW_TASK_FILE_WHY} role="alert" className="flex items-start gap-2">
        <TriangleAlert size={ICON_SIZE.md} aria-hidden className="mt-0.75 shrink-0 text-[color:var(--color-status-warning)]" />
        {t(choices.file === 'written-by-newer-atlas' ? 'newer' : 'unreadable')}
      </p>
      {/* What follows stands under the warning's words, so that it reads as one thing. */}
      {isDamaged ? <p className="-mt-1.5 pl-5.5">{t('startOverWhat')}</p> : null}
      <div className="flex gap-2 pl-5.5">
        <Button variant="outline" size="xs" onClick={() => void showNewTaskSettingsFile()}>{t('showFile')}</Button>
        {isDamaged ? <Button variant="outline" size="xs" data-testid="new-task-start-over" onClick={() => void startOver()}>{t('startOver')}</Button> : null}
      </div>
      {isRefused ? <p role="alert" className="pl-5.5">{t('notStartedOver')}</p> : null}
    </div>
  );
}

/** What new tasks start with: three values of one project, and two switches for all of them. */
export function NewTaskPane({ onArrive }: { onArrive: () => void }) {
  const t = useTranslations('settingsGathered.newTask');
  const { open, shown, isOpenFolder } = useShownProjects();
  const paths = useMemo(() => (open ?? []).map(({ path }) => path), [open]);
  const holding = useProjectsWithSettings(paths);
  const sheet = useTranslations('settingsSheet');
  const told = useToldChoices(shown?.path ?? null);
  const choices = useShownChoices();
  const [typing, setTyping] = useState<{ project: string; typed: string } | null>(null);
  const typed = typing !== null && typing.project === shown?.path ? typing.typed : null;
  const example = useStartExample(shown?.path ?? '', t('exampleText'), choices, typed);

  useEffect(() => forgetNotKept, []);

  const isWithoutProject = open?.length === 0 || (isOpenFolder && told?.kind === 'unread');
  const unread = told === null || told.kind === 'read' ? null : told.kind === 'unread' && told.why === 'no-repository' ? 'notRepository' : 'unread';
  const isTold = choices !== null;
  const isSettled = isTold || isWithoutProject || unread !== null;
  useEffect(() => {
    if (isSettled) onArrive();
  }, [isSettled, onArrive]);
  return (
    <div className="-mt-1 min-w-0">
      {/* A landing on one of the project's rows waits until they are told. */}
      {isSettled ? null : <span hidden {...{ [SETTINGS_ARRIVING_ATTRIBUTE]: '' }} />}
      {isWithoutProject ? (
        <p data-testid="new-task-no-project" className="text-body text-[color:var(--color-text-secondary)]">{t('noProject')}</p>
      ) : (
        <>
          <div className="flex h-8 min-w-0 items-center gap-3">
            <h4 id="new-task-project" className={HEADING}>{t('project')}</h4>
            {shown && open ? (
              <div className="min-w-0 max-w-80" title={shown.name}>
                <Select size="md" ariaLabelledby="new-task-project" data-testid="new-task-project" value={shown.path} options={open.map(({ path, name }) => ({ value: path, label: name, marked: holding.includes(path) ? sheet('sectionChanged') : undefined }))} onChange={showProject} />
              </div>
            ) : null}
          </div>
          {unread && shown ? (
            <p data-testid="new-task-unread" className="mt-3 text-body text-[color:var(--color-text-secondary)]">{t(unread, { folder: shown.name })}</p>
          ) : (
            <div aria-busy={!isTold || undefined} data-testid="new-task-card" className="mt-3 overflow-hidden rounded-card bg-[color:var(--color-overlay-2)]">
              <div className="flex h-11 items-center gap-2.5 border-b border-[color:var(--color-divider)] px-5">
                <span className="shrink-0 rounded-micro bg-[color:var(--color-overlay-3)] px-1.75 py-px text-label leading-label text-[color:var(--color-text-secondary)]">{t('example')}</span>
                <p className="min-w-0 truncate text-body text-[color:var(--color-text-secondary)]">{t('exampleLine', { text: t('exampleText') })}</p>
              </div>
              <NewTaskSteps projectPath={shown?.path ?? ''} choices={choices} example={example} typed={typed} onType={(next) => setTyping(next === null || !shown ? null : { project: shown.path, typed: next })} />
            </div>
          )}
        </>
      )}
      <h4 className={`mt-7 flex h-8 items-center ${HEADING}`}>{t('everywhere')}</h4>
      {/* The row's own inset is taken back, so its words and its switch stand on the pane's edges. */}
      <div className="-mx-4 mt-1">
        <OnOffSettingsRow settingId="new-task-ticket" label={t('ticket')} caption={t('ticketNote')} onOff={ticketOnOff} />
        <OnOffSettingsRow settingId="new-task-report" label={t('report')} caption={t('reportNote')} onOff={reportOnOff} />
      </div>
    </div>
  );
}
