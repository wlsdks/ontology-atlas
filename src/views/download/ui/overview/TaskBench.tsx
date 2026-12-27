import { useEffect, useRef, useState, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';

import { LISTED_TASKS, type AnswerState, type ListedTask } from '../../model/work-pieces';
import { QuietTask, SamePartTask } from './OtherTasks';
import { TaskList } from './TaskList';
import { usePageIdle, useShownState } from './use-shown-state';
import { WaitingTask } from './WaitingTask';

/** The task whose part has reached the middle of the window, so the list stands on what is being read. */
function useReadingTask(): ListedTask {
  const [reading, setReading] = useState<ListedTask>('refund');
  useEffect(() => {
    const look = () => {
      const middle = window.innerHeight / 2;
      const reached = LISTED_TASKS.filter((task) => (document.getElementById(task)?.getBoundingClientRect().top ?? Infinity) < middle);
      setReading(reached.at(-1) ?? 'refund');
    };
    look();
    // The page scrolls inside the shell's slot, and a scroll does not bubble.
    window.addEventListener('scroll', look, { capture: true, passive: true });
    window.addEventListener('resize', look);
    return () => {
      window.removeEventListener('scroll', look, { capture: true });
      window.removeEventListener('resize', look);
    };
  }, []);
  return reading;
}

/** The task list beside the tasks it names, from the one that waits; `children` follow in the same column. */
export function TaskBench({ children }: { children: ReactNode }) {
  const [answer, setAnswer] = useState<AnswerState>('waits');
  const reading = useReadingTask();
  const bench = useRef<HTMLDivElement>(null);
  const wanted = { answer, reading };
  const shown = useShownState(bench, wanted);
  const idle = usePageIdle();
  const [reached, setReached] = useState(false);
  return (
    <div className={PAGE_GUTTER}>
      <div ref={bench} className={cn(PAGE_COLUMN, 'overview-bench')}>
        <div className="overview-bench-list">
          <TaskList shown={shown} wanted={wanted} ready={idle || reached} />
        </div>
        <div className="min-w-0">
          <WaitingTask answer={shown.answer} onAnswer={setAnswer} onReach={() => setReached(true)} />
          <SamePartTask />
          <QuietTask />
          {children}
        </div>
      </div>
    </div>
  );
}
