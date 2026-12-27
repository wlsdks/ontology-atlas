import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { pieceSrc, workPieces, type AnswerState, type ExampleTask, type ListedTask, type PieceSpot } from '../../model/work-pieces';

const spotStyle = ({ left, top, width, height }: PieceSpot) => ({
  left: `${left * 100}%`,
  top: `${top * 100}%`,
  width: `${width * 100}%`,
  height: `${height * 100}%`,
});

/** The list to draw: the last one stays until the next picture is ready, or a slow one would leave a hole. */
function useReadyList(answer: AnswerState, reading: ListedTask, locale: string) {
  const [shown, setShown] = useState({ answer, reading });
  useEffect(() => {
    const picture = new Image();
    // A picture that fails still changes the list, so its rows stay true to the answer.
    picture.onload = picture.onerror = () => setShown({ answer, reading });
    picture.src = pieceSrc(`work-list-${answer}-${reading}`, locale);
    return () => {
      picture.onload = picture.onerror = null;
    };
  }, [answer, reading, locale]);
  return shown;
}

/**
 * The app's own task list as the page's index: each row is a link to that task's part. The picture
 * is the list as it stands after the visitor's answer, with the task being read open.
 */
export function TaskList({ answer, reading }: { answer: AnswerState; reading: ListedTask }) {
  const t = useTranslations('download.tasks');
  const locale = useLocale();
  const { sizes, rows } = workPieces(locale);
  const shown = useReadyList(answer, reading, locale);
  const name = `work-list-${shown.answer}-${shown.reading}` as const;
  const rowOf = rows[shown.answer][shown.reading];
  const tasks = (Object.keys(rowOf) as ExampleTask[]).sort((a, b) => rowOf[a].top - rowOf[b].top);

  return (
    <nav aria-label={t('label')} data-testid="gateway-tasks" className="overview-frame relative">
      <img src={pieceSrc(name, locale)} {...sizes[name]} alt="" decoding="async" className="block h-auto w-full" />
      {tasks.map((task) => (
        <a
          key={task}
          href={`#${task}`}
          aria-current={task === reading ? 'location' : undefined}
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
