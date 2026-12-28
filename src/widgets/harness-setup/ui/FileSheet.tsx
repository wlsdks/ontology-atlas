import type { ReactNode } from 'react';
import { Copy, FileText } from 'lucide-react';

import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { TranslateFn } from './harness-setup-item';

/** Draws a Markdown file as a document; the host brings the app's one reader of them. */
export type RenderDocument = (file: { path: string; text: string }) => ReactNode;

/** One file read whole: its path, its text, and its facts beside the text or, on a narrow sheet, under it. */
export function FileSheet({
  path,
  itemKey,
  headingId,
  scrollKey,
  action = null,
  consequence,
  text,
  facts,
  t,
}: {
  path: string;
  itemKey: string;
  headingId?: string;
  scrollKey: string | null;
  /** Stands before the copy button. */
  action?: ReactNode;
  consequence: string | null;
  text: ReactNode;
  facts: ReactNode;
  t: TranslateFn;
}) {
  const scroller = useKeptScroll<HTMLDivElement>(scrollKey);
  const { state, copy } = useCopyFeedback();
  return (
    <article data-testid="harness-item-detail" data-harness-item={itemKey} className="@container/sheet flex min-h-0 flex-1 flex-col">
      <header className="flex h-13 shrink-0 items-center gap-3 border-b border-[color:var(--color-divider)] pr-5 pl-6">
        <FileText size={ICON_SIZE.lg} aria-hidden className="shrink-0 text-[color:var(--color-text-tertiary)]" />
        <h2 id={headingId} title={path} className="min-w-0 flex-1 truncate text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{path}</h2>
        {action}
        <Button variant="ghost" size="sm" data-testid="harness-copy-path" onClick={() => void copy(path)}>
          <Copy size={ICON_SIZE.lg} aria-hidden />
          {state === 'copied' ? t('loop.copied') : state === 'failed' ? t('loop.copyFailed') : t('loop.copyPath')}
        </Button>
      </header>
      <div
        ref={scroller}
        /* Its text has nothing to press, so the keyboard scrolls it from here. */
        tabIndex={0}
        role="region"
        aria-labelledby={headingId}
        data-testid="harness-file-scroll"
        className="atlas-scroll-quiet min-h-0 flex-1 overflow-y-auto focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
      >
        <div className="grid grid-cols-[minmax(0,42.5rem)] justify-center gap-x-[clamp(4rem,5.8vw,7rem)] gap-y-9 px-12 pt-9 pb-[var(--page-bottom-breath)] @max-[44rem]/sheet:px-8 @min-[60rem]/sheet:grid-cols-[minmax(0,42.5rem)_minmax(0,23.25rem)]">
          <div className="min-w-0">
            {consequence ? <p data-harness-consequence className="mb-5 text-pretty text-body text-[color:var(--color-amber-source-text-a95)]">{consequence}</p> : null}
            {text}
          </div>
          <div data-harness-facts className="flex min-w-0 flex-col gap-8">{facts}</div>
        </div>
      </div>
    </article>
  );
}
