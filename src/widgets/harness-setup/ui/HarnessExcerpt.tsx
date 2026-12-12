import { useId, useState, type ReactNode } from 'react';

import { Button, CloseButton, Dialog, DialogBody } from '@/shared/ui';

import type { TranslateFn } from './harness-setup-item';

/** Lines an excerpt draws; the whole text opens in a dialog with its own single scroll. */
export const EXCERPT_ROWS = 8;

/** The first `EXCERPT_ROWS` lines, or a window of that many starting at `start`. O(1). */
export function excerptWindow(total: number, start = 0): { start: number; end: number } {
  if (total <= EXCERPT_ROWS) return { start: 0, end: total };
  const from = Math.min(Math.max(0, start), total - EXCERPT_ROWS);
  return { start: from, end: from + EXCERPT_ROWS };
}

/**
 * Under an excerpt: how much of the text it shows and, when that is not all of it, Show all, which
 * opens the whole text in a dialog. Escape or the close button returns focus to Show all.
 */
export function ExcerptFooter({
  window,
  total,
  title,
  renderWhole,
  t,
}: {
  window: { start: number; end: number };
  total: number;
  title: string;
  renderWhole: () => ReactNode;
  t: TranslateFn;
}) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const whole = window.end - window.start >= total;
  return (
    <div data-harness-excerpt-footer className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
      <span className="text-label tabular-nums text-[color:var(--color-text-tertiary)]">
        {whole || window.start > 0
          ? t('preview.allLines', { total })
          : t('preview.firstLines', { shown: window.end - window.start, total })}
      </span>
      {whole ? null : (
        <>
          <Button variant="outline" size="sm" data-testid="harness-show-all" onClick={() => setOpen(true)}>
            {t('preview.showAll')}
          </Button>
          <Dialog open={open} onClose={() => setOpen(false)} labelledBy={titleId} size="lg" testId="harness-show-all-dialog">
            <div className="flex max-h-[min(80vh,48rem)] flex-col">
              <div className="flex items-start gap-3">
                <h2 id={titleId} className="min-w-0 flex-1 break-all font-mono text-body-lg text-[color:var(--color-text-primary)]">
                  {title}
                </h2>
                <CloseButton label={t('close')} onClick={() => setOpen(false)} className="-mt-1 -mr-1 flex-none" />
              </div>
              <DialogBody className="mt-4 pr-1">{open ? renderWhole() : null}</DialogBody>
            </div>
          </Dialog>
        </>
      )}
    </div>
  );
}
