import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { LISTED_TASKS, pieceSrc, workPieces, type ExampleTask, type PieceSpot } from '../../model/work-pieces';
import { listKey, type ExampleState } from './use-shown-state';

const spotStyle = ({ left, top, width, height }: PieceSpot) => ({
  left: `${left * 100}%`,
  top: `${top * 100}%`,
  width: `${width * 100}%`,
  height: `${height * 100}%`,
});

const LISTS = (['waits', 'allowed', 'denied'] as const).flatMap((answer) => LISTED_TASKS.map((reading): ExampleState => ({ answer, reading })));

/**
 * The app's own task list as the page's index: each row is a link to that task's part. The picture
 * is the list as it stands after the visitor's answer, with the task being read open. The others are
 * on the page unseen from `ready` on, or as soon as one is `wanted`, so a change draws at once.
 */
export function TaskList({ shown, wanted, ready }: { shown: ExampleState; wanted: ExampleState; ready: boolean }) {
  const t = useTranslations('download.tasks');
  const locale = useLocale();
  const { sizes, rows } = workPieces(locale);
  const rowOf = rows[shown.answer][shown.reading];
  const tasks = (Object.keys(rowOf) as ExampleTask[]).sort((a, b) => rowOf[a].top - rowOf[b].top);

  return (
    <nav aria-label={t('label')} data-testid="gateway-tasks" className="overview-frame relative">
      {LISTS.filter((state) => ready || [shown, wanted].some((one) => listKey(one) === listKey(state))).map((state) => {
        const name = `work-list-${state.answer}-${state.reading}` as const;
        const isShown = listKey(state) === listKey(shown);
        return (
          <img
            key={name}
            data-state={listKey(state)}
            src={pieceSrc(name, locale)}
            {...sizes[name]}
            alt=""
            // Decoded in the frame that shows it: a picture decoded later leaves one empty.
            decoding="sync"
            className={cn('block h-auto w-full transition-none', !isShown && 'invisible absolute inset-0')}
          />
        );
      })}
      {tasks.map((task) => (
        <a
          key={task}
          href={`#${task}`}
          aria-current={task === shown.reading ? 'location' : undefined}
          data-testid={`gateway-task-${task}`}
          style={spotStyle(rowOf[task])}
          className="overview-press absolute hover:bg-[color:var(--color-tap-highlight)]"
        >
          <span className="sr-only">{t(task)}</span>
        </a>
      ))}
    </nav>
  );
}
