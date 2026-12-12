import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui/controls/button';
import { PAGE_TITLE } from '@/shared/ui/tokens/page-frame';

export interface ReadFailedAction {
  label: string;
  onClick: () => void;
  icon?: ReactNode;
  testId?: string;
}

/**
 * A read that failed: one centred column of a short title, one sentence at the body step and the one
 * way forward. It stands where the wait before it stood, on the stage the parent's `PAGE_STAGE_FILL`
 * gives it. The person reads what happened and what to do; a native command's name or an error
 * string never reaches them here.
 */
export function ReadFailedStage({
  title,
  body,
  action,
  className,
  ...rest
}: {
  title: string;
  body: string;
  action?: ReadFailedAction;
  className?: string;
  [data: `data-${string}`]: string | boolean | undefined;
}) {
  return (
    <section
      {...rest}
      role="status"
      data-read-failed-stage=""
      className={cn(
        'motion-swap-in mx-auto my-auto flex w-full max-w-[var(--measure-stage-column)] flex-col items-center py-6 text-center',
        className,
      )}
    >
      <h2 className={cn(PAGE_TITLE, 'text-balance break-keep')}>{title}</h2>
      <p className="mt-3 max-w-md text-balance break-keep text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">
        {body}
      </p>
      {action ? (
        // Marked as the stage's action, as `FeatureStage` and `PreviewStage` mark theirs, so the stage-fit walk finds it.
        <Button variant="primary" data-feature-stage-action="" data-testid={action.testId} onClick={action.onClick} className="mt-7 atlas-touch-floor">
          {action.icon}
          {action.label}
        </Button>
      ) : null}
    </section>
  );
}
