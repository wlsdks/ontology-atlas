import { useLayoutEffect, useRef } from 'react';

import { cn } from '@/shared/lib/cn';

import type { ConfigPreview } from '../lib/pretty-config';
import type { TranslateFn } from './harness-setup-item';

/**
 * The config that calls a hook, with line numbers and the calling line marked: amber with an inset
 * rule when the file it calls is missing, a neutral tint otherwise. The code scrolls on its own,
 * centred on the calling line; `fill` gives it the detail's remaining height, `wrap` folds long
 * lines and shows the whole file where the detail is a column of its own.
 */
export function HarnessConfigPreview({
  path,
  preview,
  missing,
  wrap,
  fill,
  t,
}: {
  path: string;
  preview: ConfigPreview;
  missing: boolean;
  wrap: boolean;
  fill: boolean;
  t: TranslateFn;
}) {
  const hitLine = preview.hit === null ? null : preview.hit + 1;
  const codeRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const code = codeRef.current;
    const hit = code?.querySelector<HTMLElement>('[data-harness-config-hit]');
    if (!code || !hit) return;
    code.scrollTop = Math.max(0, hit.offsetTop - (code.clientHeight - hit.offsetHeight) / 2);
  }, [preview, fill]);
  return (
    <figure
      data-testid="harness-config-preview"
      className={cn('overflow-hidden rounded-card border border-[color:var(--color-border-soft)]', fill && 'flex min-h-36 flex-1 flex-col')}
    >
      <figcaption className="flex items-baseline justify-between gap-3 border-b border-[color:var(--color-divider)] bg-[color:var(--color-overlay-1)] px-2.5 py-1.5 text-label">
        <span className="min-w-0 truncate font-mono text-[color:var(--color-text-secondary)]">{path}</span>
        {hitLine !== null ? (
          <span className="shrink-0 text-[color:var(--color-text-quaternary)]">
            {t(missing ? 'loop.configHitMissing' : 'loop.configHitNamed', { line: hitLine })}
          </span>
        ) : null}
      </figcaption>
      {/* Focusable, so a keyboard can scroll a line wider than the pane. */}
      <div
        ref={codeRef}
        tabIndex={0}
        aria-label={path}
        className={cn(
          'relative overflow-auto py-1.5 font-mono text-body',
          fill ? 'min-h-0 flex-1' : !wrap && 'max-h-72',
          'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
        )}
      >
        <div className={wrap ? 'min-w-0' : 'min-w-max'}>
          {preview.lines.map((line, index) => {
            const hit = index === preview.hit;
            return (
              <div
                key={index}
                data-harness-config-hit={hit ? (missing ? 'missing' : 'named') : undefined}
                className={cn(
                  'grid grid-cols-[2.25rem_minmax(0,1fr)]',
                  hit
                    ? missing
                      ? 'bg-[color:var(--color-amber-source-a08)] text-[color:var(--color-text-primary)] shadow-[inset_2px_0_0_var(--color-amber-source-a90)]'
                      : 'bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-primary)]'
                    : 'text-[color:var(--color-text-secondary)]',
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'select-none pr-3 text-right tabular-nums',
                    hit ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--color-text-quaternary)]',
                  )}
                >
                  {index + 1}
                </span>
                <span className={cn('pr-3', wrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre')}>{line}</span>
              </div>
            );
          })}
        </div>
      </div>
    </figure>
  );
}
