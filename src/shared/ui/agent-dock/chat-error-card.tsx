import type { ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';

import { controlClass } from '../control-class';
import { ICON_SIZE } from '../tokens/icon-size';

/** The row the error card's repairs sit in. */
export const CHAT_ERROR_ACTIONS_CLASS = 'flex min-w-0 flex-wrap items-center gap-1.5';

/**
 * A turn that could not finish: what went wrong, what repairs it, and the raw words folded under
 * Details. The repairs and the folded text are the caller's.
 */
export function ChatErrorCard({
  title,
  hint,
  testId,
  children,
  ...data
}: {
  title: ReactNode;
  hint: ReactNode;
  testId: string;
  children?: ReactNode;
} & Record<`data-${string}`, string | undefined>) {
  return (
    <div
      {...data}
      data-testid={testId}
      role="alert"
      className="grid break-keep gap-2.5 rounded-card border border-[color:var(--color-danger-a32)] bg-[color:var(--color-danger-a08)] p-[var(--card-pad)]"
    >
      <div className="grid gap-1">
        <p className="flex items-start gap-1.5 text-body-lg leading-display-tight font-[var(--font-weight-emphasis)] text-[color:var(--color-status-danger)]">
          <TriangleAlert size={ICON_SIZE.md} aria-hidden className="mt-px shrink-0" />
          {title}
        </p>
        <p className="text-label leading-prose text-[color:var(--color-text-tertiary)]">{hint}</p>
      </div>
      {children}
    </div>
  );
}

/** The folded raw text under an error card. */
export function ChatErrorDetails({
  summary,
  summaryTestId,
  children,
}: {
  summary: string;
  summaryTestId: string;
  children: ReactNode;
}) {
  return (
    <details>
      <summary
        data-testid={summaryTestId}
        className={controlClass({
          shape: 'link',
          size: 'sm',
          tone: 'muted',
          hoverInk: 'strong',
          className: 'list-none',
        })}
      >
        {summary}
      </summary>
      {children}
    </details>
  );
}

/** One raw line under Details. */
export const CHAT_ERROR_RAW_CLASS =
  'mt-1.5 whitespace-pre-wrap break-all font-mono text-caption leading-caption text-[color:var(--color-text-quaternary)]';
