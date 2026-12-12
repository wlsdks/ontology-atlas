import { cn } from '@/shared/lib/cn';

import { previewWindow, visibleSegments, type ConfigPreview } from '../lib/config-preview';
import { EXCERPT_ROWS, ExcerptFooter } from './HarnessExcerpt';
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
 * one-line file was split to be readable. Long lines wrap; nothing scrolls inside it. It draws
 * `EXCERPT_ROWS` lines centred on the calling line, and Show all opens the whole file (up to
 * `PREVIEW_ROWS_MAX` rows, the rest counted) in a dialog.
 */
export function HarnessConfigPreview({
  path,
  preview,
  missing,
  whole = false,
  t,
}: {
  path: string;
  preview: ConfigPreview;
  missing: boolean;
  /** The dialog's copy: every row, no footer. */
  whole?: boolean;
  t: TranslateFn;
}) {
  const numbered = !preview.reformatted;
  const total = preview.lines.length;
  const { start, end } = whole
    ? previewWindow(total, preview.hit)
    : previewWindow(total, preview.hit, EXCERPT_ROWS);
  const caption =
    preview.hit === null
      ? null
      : numbered
        ? t(missing ? 'loop.configHitMissing' : 'loop.configHitNamed', { line: preview.hit + 1 })
        : t('loop.configReformatted');
  return (
    <div className="flex flex-col gap-2">
      <figure
        data-testid={whole ? undefined : 'harness-config-preview'}
        data-harness-config-reformatted={preview.reformatted || undefined}
        className="overflow-hidden rounded-card border border-[color:var(--color-border-soft)]"
      >
        <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-[color:var(--color-divider)] bg-[color:var(--color-overlay-1)] px-2.5 py-1.5 text-label">
          <span className="min-w-0 break-all font-mono text-[color:var(--color-text-secondary)]">{path}</span>
          {caption ? <span className="shrink-0 text-[color:var(--color-text-quaternary)]">{caption}</span> : null}
        </figcaption>
        <div className="py-1.5 font-mono text-body">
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
                <span className="whitespace-pre-wrap break-all pr-3">
                  <LineText line={line} />
                </span>
              </div>
            );
          })}
          {end < total ? <CountRow text={t('loop.configLinesBelow', { count: total - end })} /> : null}
        </div>
      </figure>
      {whole ? null : (
        <ExcerptFooter
          window={{ start, end }}
          total={total}
          title={path}
          renderWhole={() => <HarnessConfigPreview path={path} preview={preview} missing={missing} whole t={t} />}
          t={t}
        />
      )}
    </div>
  );
}
