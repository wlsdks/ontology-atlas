import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import { LEFT_CLASS } from './LeftToDo';

export const WIDE = 'h-9 w-full rounded-card';
export const BESIDE = 'flex-none';

export interface FrameProps {
  ref?: React.Ref<HTMLElement>;
  is?: string;
  testId?: string;
  icon: ReactNode;
  title: string;
  says?: ReactNode;
  /** Why the last press did nothing. */
  trouble?: string | null;
  children?: ReactNode;
}

/** What is next of a task, in one line, its press at the end. */
export function Row({ ref, is, testId = 'work-left', icon, title, says, trouble = null, children = null }: FrameProps) {
  return (
    <section ref={ref} aria-label={title} data-testid={testId} data-form="row" data-left={is} className="flex min-w-0 items-center gap-3">
      <span className="grid h-6 w-4 flex-none place-items-center self-start text-[color:var(--color-text-secondary)] [section:has(button)>&]:mt-1">{icon}</span>
      <div className="min-w-0 flex-1 text-body leading-body tabular-nums break-keep">
        <h3 className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{title}</h3>
        {says ? <p className="text-[color:var(--color-text-secondary)]">{says}</p> : null}
        {trouble ? <p role="alert" data-testid="work-left-failed" className="text-[color:var(--color-status-warning)]">{trouble}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** What is next of a task, as the first card of its result. */
export function Card({ ref, is, testId = 'work-left', icon, title, says, trouble = null, status = false, children = null }: FrameProps & { status?: boolean }) {
  return (
    <section ref={ref} aria-label={title} data-testid={status ? 'work-left-sent' : testId} data-left={is} role={status ? 'status' : undefined} className={cn('flex-none p-1.5', LEFT_CLASS)}>
      <div className="flex gap-2.5 px-2.5 pb-3 pt-2.5">
        <span className="grid h-6 w-4 flex-none place-items-center text-[color:var(--color-text-secondary)]">{icon}</span>
        <div className="min-w-0 flex-1">
          <h3 className="text-title leading-title font-[var(--font-weight-emphasis)] tabular-nums text-[color:var(--color-text-primary)]">{title}</h3>
          {says ? <div className="pt-0.5 text-body leading-body tabular-nums break-keep text-[color:var(--color-text-secondary)]">{says}</div> : null}
        </div>
      </div>
      {trouble ? <p role="alert" data-testid="work-left-failed" className="-mt-1.5 pb-3 pl-9 pr-2.5 text-body leading-body break-keep text-[color:var(--color-status-warning)]">{trouble}</p> : null}
      {children}
    </section>
  );
}
