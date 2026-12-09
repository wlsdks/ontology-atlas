import { useLayoutEffect, useRef } from 'react';

import { cn } from '@/shared/lib/cn';

import { previewWindow, visibleSegments, type ConfigPreview } from '../lib/config-preview';
import type { TranslateFn } from './harness-setup-item';

function LineText({ line }: { line: string }) {
  const { segments, cut } = visibleSegments(line);
  return (
    <>
      {segments.map((segment, index) =>
        'codePoint' in segment ? (
          <span
            key={index}
            data-harness-config-control
            className="mx-px rounded-micro border border-[color:var(--color-amber-source-a35)] px-0.5 text-caption leading-caption text-[color:var(--color-amber-source-text-a95)]"
          >
            {segment.codePoint}
          </span>
        ) : (
          segment.text
        ),
      )}
      {cut ? <span className="text-[color:var(--color-text-quaternary)]">…</span> : null}
    </>
  );
}

function CountRow({ text }: { text: string }) {
  return <div className="py-0.5 pl-[2.25rem] font-sans text-label text-[color:var(--color-text-quaternary)]">{text}</div>;
}

/**
 * The config that calls a hook, the calling line marked: amber with an inset rule when the file it
 * calls is missing, a neutral tint otherwise. Line numbers are the file's own, absent when a
 * one-line file was split to be readable. The code scrolls on its own, centred on the calling line,
 * and draws at most `PREVIEW_ROWS_MAX` rows around it; `fill` gives it the detail's remaining
 * height, `wrap` folds long lines where the detail is a column of its own.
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
  const numbered = !preview.reformatted;
  const { start, end } = previewWindow(preview.lines.length, preview.hit);
  const codeRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const code = codeRef.current;
    const hit = code?.querySelector<HTMLElement>('[data-harness-config-hit]');
    if (!code || !hit) return;
    code.scrollTop = Math.max(0, hit.offsetTop - (code.clientHeight - hit.offsetHeight) / 2);
  }, [preview, fill]);
  const caption =
    preview.hit === null
      ? null
      : numbered
        ? t(missing ? 'loop.configHitMissing' : 'loop.configHitNamed', { line: preview.hit + 1 })
        : t('loop.configReformatted');
  return (
    <figure
      data-testid="harness-config-preview"
      data-harness-config-reformatted={preview.reformatted || undefined}
      className={cn('overflow-hidden rounded-card border border-[color:var(--color-border-soft)]', fill && 'flex min-h-36 flex-1 flex-col')}
    >
      <figcaption className="flex items-baseline justify-between gap-3 border-b border-[color:var(--color-divider)] bg-[color:var(--color-overlay-1)] px-2.5 py-1.5 text-label">
        <span className="min-w-0 truncate font-mono text-[color:var(--color-text-secondary)]">{path}</span>
        {caption ? <span className="shrink-0 text-[color:var(--color-text-quaternary)]">{caption}</span> : null}
      </figcaption>
      {/* Focusable, so a keyboard can scroll a line wider than the pane. */}
      <div
        ref={codeRef}
        tabIndex={0}
        aria-label={path}
        className={cn(
          'relative overflow-auto py-1.5 font-mono text-body',
          fill ? 'min-h-0 flex-1' : wrap ? 'max-h-112' : 'max-h-72',
          'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
        )}
      >
        <div className={wrap ? 'min-w-0' : 'min-w-max'}>
          {start > 0 ? <CountRow text={t('loop.configLinesAbove', { count: start })} /> : null}
          {preview.lines.slice(start, end).map((line, offset) => {
            const index = start + offset;
            const hit = index === preview.hit;
            return (
              <div
                key={index}
                data-harness-config-line={numbered ? index + 1 : undefined}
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
                  {numbered ? index + 1 : null}
                </span>
                <span className={cn('pr-3', wrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre')}>
                  <LineText line={line} />
                </span>
              </div>
            );
          })}
          {end < preview.lines.length ? <CountRow text={t('loop.configLinesBelow', { count: preview.lines.length - end })} /> : null}
        </div>
      </div>
    </figure>
  );
}
