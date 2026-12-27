import { useEffect, useState, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';

import { LISTED_TASKS, type AnswerState, type ListedTask } from '../../model/work-pieces';
import { QuietTask, SamePartTask } from './OtherTasks';
import { TaskList } from './TaskList';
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
  return (
    <div className={PAGE_GUTTER}>
      <div className={cn(PAGE_COLUMN, 'overview-bench')}>
        <div className="overview-bench-list">
          <TaskList answer={answer} reading={reading} />
        </div>
        <div className="min-w-0">
          <WaitingTask answer={answer} onAnswer={setAnswer} />
          <SamePartTask />
          <QuietTask />
          {children}
        </div>
      </div>
    </div>
  );
}
