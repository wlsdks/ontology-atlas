import { useEffect, useState, useSyncExternalStore } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { BRANCH_INK } from '@/widgets/git-repository';
import { rowNameOf } from '@/widgets/work-monitor';

import { workDesk } from '../desk';
import { ALONE, MeetingLines, MET, RING_AT } from './MeetingLines';
import { meetingOf, type Meeting } from './place-meeting';
import type { StartPlace } from '../../../model/work/start-place';
import { useLastReason, useTasksAtPlace } from './use-place-now';

export interface PlaceMeetingProps {
  /** Any folder of the repository the task starts in: the form's `place`. */
  project: string;
  place: StartPlace;
  onOpenTask: (taskId: string) => void;
}

const HUES = [1, 2, 3, 4, 5] as const;
const LABEL = 'text-label leading-label text-[color:var(--color-text-secondary)]';
const NAME = 'truncate text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
const BEFORE_RING = '18px';
const AFTER_RING = '52px';

/** Whether another task changes the place now, and why it was changed last. */
export function PlaceMeeting({ project, place, onOpenTask }: PlaceMeetingProps) {
  const t = useTranslations('workStatus.startWork.placeOnMap');
  const [attempt, setAttempt] = useState(0);
  const meeting = meetingOf(useTasksAtPlace(project, place.slug, attempt));
  const task = useTaskWords(meeting.is === 'met' ? meeting.most.task : null);
  const note = useNote(meeting);
  const heading = () => {
    switch (meeting.is) {
      case 'untold':
        return t('untold', { count: meeting.count });
      default:
        return t(meeting.is);
    }
  };
  const files = meeting.is === 'met' ? meeting.most.files : 0;
  return (
    <section data-testid="start-place-meeting" data-meeting={meeting.is} aria-label={place.title} className="mt-2.5 min-w-0">
      <div className="flex min-h-7 items-center gap-4">
        <h2 role="status" className="min-w-0 flex-1 break-keep text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{heading()}</h2>
        {meeting.is === 'met' ? <Button size="sm" variant="outline" className="flex-none" data-testid="start-place-open" aria-label={t('openNamed', { task: task.name })} onClick={() => onOpenTask(meeting.most.task)}>{t('open')}</Button> : null}
        {meeting.is === 'failed' ? <Button size="sm" variant="outline" className="flex-none" onClick={() => setAttempt((last) => last + 1)}>{t('again')}</Button> : null}
      </div>
      {note === null ? null : <p data-testid="start-place-note" className={cn(LABEL, 'mt-1 break-keep')}>{note}</p>}
      <div
        role="img"
        aria-label={meeting.is === 'met' ? t('pictureMet', { task: task.name, place: place.title, count: files, others: meeting.others }) : t('pictureAlone', { place: place.title, folder: place.folder })}
        className="relative mt-5"
        style={{ height: meeting.is === 'met' ? MET.height : ALONE.height }}
      >
        <MeetingLines ink={meeting.is === 'met' ? task.ink : null} />
        {meeting.is === 'met' ? (
          <>
            <p className="absolute left-0 flex items-baseline gap-2" style={{ top: MET.other - 33, width: `calc(${RING_AT} - ${BEFORE_RING})` }}>
              <span title={task.name} className={NAME}>{task.name}</span>
              {meeting.others > 0 ? <span className={cn(LABEL, 'flex-none')}>{t('others', { count: meeting.others })}</span> : null}
            </p>
            <p className={cn(LABEL, 'absolute left-0')} style={{ top: MET.other + 11 }}>
              {t.rich('files', { count: files, number: (number) => <b className={cn('font-[var(--font-weight-emphasis)] tabular-nums', task.ink)}>{number}</b> })}
            </p>
          </>
        ) : null}
        <p className={cn(NAME, 'absolute left-0')} style={{ top: (meeting.is === 'met' ? MET.own : ALONE.place) + 12 }}>{t('newTask')}</p>
        <div className="absolute right-0 -translate-y-1/2" style={{ left: `calc(${RING_AT} + ${AFTER_RING})`, top: meeting.is === 'met' ? MET.place : ALONE.place }}>
          <p title={place.title} className={NAME}>{place.title}</p>
          <p title={place.folder} className="mt-0.5 truncate font-mono text-label leading-label text-[color:var(--color-text-tertiary)]">{place.folder}</p>
        </div>
      </div>
      <Reason key={place.slug} project={project} slug={place.slug} />
    </section>
  );
}

/** What stands beside the heading's claim, so that it says no more than was read. */
function useNote(meeting: Meeting): string | null {
  const t = useTranslations('workStatus.startWork.placeOnMap');
  if (meeting.is === 'nobody') return t('covers');
  if (meeting.is !== 'met') return null;
  const notes = [meeting.isOld ? t('old') : null, meeting.untold > 0 ? t('alsoUntold', { count: meeting.untold }) : null].filter((note) => note !== null);
  return notes.length > 0 ? notes.join(' ') : null;
}

/** The task's name in the list, and the colour that its place in the list gives it. */
function useTaskWords(id: string | null): { name: string; ink: string } {
  const t = useTranslations('workStatus.startWork.placeOnMap');
  const { tasks } = useSyncExternalStore(workDesk.subscribe, workDesk.read, workDesk.read);
  const at = tasks?.findIndex((task) => task.id === id) ?? -1;
  const task = tasks?.[at];
  const isUnheard = id !== null && task === undefined;
  useEffect(() => {
    if (isUnheard) void workDesk.refresh();
  }, [id, isUnheard]);
  return {
    name: task ? rowNameOf({ kind: 'task', key: task.id, task, session: null, here: [] }) : t('otherTask'),
    ink: BRANCH_INK[HUES[Math.max(0, at) % HUES.length]!],
  };
}

function Reason({ project, slug }: { project: string; slug: string }) {
  const t = useTranslations('workStatus.startWork.placeOnMap');
  const format = useFormatter();
  const { value, hasFailed } = useLastReason(project, slug);
  if (value === null) return null;
  const at = value && new Date(value.at);
  const isThisYear = at?.getFullYear() === new Date().getFullYear();
  return (
    <div data-testid="start-place-reason" className="mt-3 flex min-w-0 items-baseline gap-4 border-t border-[color:var(--color-border-soft)] pt-3">
      {value && at ? (
        <>
          <p className="flex-none text-label leading-label text-[color:var(--color-text-tertiary)]">{t('changedOn', { date: format.dateTime(at, { month: 'short', day: 'numeric', ...(isThisYear ? null : { year: 'numeric' }) }) })}</p>
          <p title={value.says} className="truncate min-w-0 flex-1 text-body leading-body text-[color:var(--color-text-primary)]">{value.says}</p>
        </>
      ) : (
        <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t(hasFailed ? 'reasonFailed' : 'reasonReading')}</p>
      )}
    </div>
  );
}
