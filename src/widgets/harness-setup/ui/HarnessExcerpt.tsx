import { useId, useLayoutEffect, useState, type ReactNode, type RefObject } from 'react';

import { Button, CloseButton, Dialog, DialogBody } from '@/shared/ui';

import type { TranslateFn } from './harness-setup-item';

/** Lines an excerpt draws; the whole text opens in a dialog with its own single scroll. */
export const EXCERPT_ROWS = 8;

/** Lines a filling excerpt draws at most to measure against its height; past them Show all reads on. */
export const FILL_ROWS_MAX = 200;

/**
 * How many of a filling excerpt's `drawn` rows stand whole inside `ref`'s padding box, rechecked as
 * it resizes; `EXCERPT_ROWS` until it is laid out. O(rows) per check.
 */
export function useRowsInView(ref: RefObject<HTMLElement | null>, drawn: number | null): number {
  const [rows, setRows] = useState(() => Math.min(EXCERPT_ROWS, drawn ?? 0));
  useLayoutEffect(() => {
    const element = ref.current;
    if (drawn === null || !element || typeof ResizeObserver === 'undefined') return undefined;
    const check = () => {
      if (element.clientHeight === 0) return;
      const bottom = element.getBoundingClientRect().bottom - (Number.parseFloat(getComputedStyle(element).paddingBottom) || 0);
      let whole = 0;
      for (const row of element.children) {
        if (row.getBoundingClientRect().bottom > bottom + 0.5) break;
        whole += 1;
      }
      setRows(Math.min(whole, drawn));
    };
    const observer = new ResizeObserver(check);
    observer.observe(element);
    check();
    return () => observer.disconnect();
  }, [ref, drawn]);
  return drawn === null ? 0 : rows;
}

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
  const whole = window.end - window.start >= total;
  return (
    <div data-harness-excerpt-footer className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
      <span className="text-label tabular-nums text-[color:var(--color-text-tertiary)]">
        {whole || window.start > 0 || window.end === 0
          ? t('preview.allLines', { total })
          : t('preview.firstLines', { shown: window.end - window.start, total })}
      </span>
      {whole ? null : (
        <>
          <Button variant="outline" size="sm" data-testid="harness-show-all" onClick={() => setOpen(true)}>
            {t('preview.showAll')}
          </Button>
          <WholeTextDialog open={open} onClose={() => setOpen(false)} title={title} testId="harness-show-all-dialog" t={t}>
            {renderWhole}
          </WholeTextDialog>
        </>
      )}
    </div>
  );
}

/**
 * A whole text in a dialog with its own single scroll, titled by its path. The body is a
 * `guide-detail` container, so a side-by-side diff inside it lays its two files out in columns as
 * the right column does. Escape or the close button returns focus to whatever opened it.
 */
export function WholeTextDialog({
  open,
  onClose,
  title,
  testId,
  children,
  t,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  testId: string;
  children: () => ReactNode;
  t: TranslateFn;
}) {
  const titleId = useId();
  return (
    <Dialog open={open} onClose={onClose} labelledBy={titleId} size="lg" testId={testId}>
      <div className="flex max-h-[min(80vh,48rem)] flex-col">
        <div className="flex items-start gap-3">
          <h2 id={titleId} className="min-w-0 flex-1 [overflow-wrap:anywhere] font-mono text-body-lg text-[color:var(--color-text-primary)]">
            {title}
          </h2>
          <CloseButton label={t('close')} onClick={onClose} className="-mt-1 -mr-1 flex-none" />
        </div>
        <DialogBody className="mt-4 pr-1">
          <div className="@container/guide-detail">{open ? children() : null}</div>
        </DialogBody>
      </div>
    </Dialog>
  );
}
