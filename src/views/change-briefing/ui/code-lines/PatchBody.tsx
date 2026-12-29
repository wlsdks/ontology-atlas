import { useMemo, useRef, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { RowButton } from '@/shared/ui';
import { CodeLineText } from '@/shared/ui/authored-text/code-line-text';
import { patchLines, previewLines, shownCount, type PatchLine } from '../../model/patch-lines';

const TONES: Record<Exclude<PatchLine['kind'], 'gap'>, string> = {
  same: 'text-[color:var(--color-text-tertiary)]',
  added: 'bg-[color:var(--color-success-a12)] text-[color:var(--color-text-primary)]',
  removed: 'bg-[color:var(--color-danger-a12)] text-[color:var(--color-text-secondary)]',
};
const SIGNS = { same: ' ', added: '+', removed: '-' } as const;

/** The changed lines of one file: the first `previewed` that say what the change does, then all of them on a press. */
export function PatchBody({ patch, previewed, showsAll, onShowsAll, cutNote, isNumbered = false, testId }: {
  patch: string;
  previewed: number;
  showsAll: boolean;
  onShowsAll: (showsAll: boolean) => void;
  /** Said under the last line when the patch itself is not the whole change. */
  cutNote?: (count: number) => ReactNode;
  /** Each line starts with its number in the file. */
  isNumbered?: boolean;
  testId: string;
}) {
  const t = useTranslations('changeBriefing.lastWork');
  const body = useRef<HTMLDivElement>(null);
  const intent = useFocusIntent();
  const lines = useMemo(() => patchLines(patch), [patch]);
  const preview = useMemo(() => previewLines(patch, previewed), [patch, previewed]);
  const shown = showsAll ? lines : preview;
  const total = shownCount(lines);
  const unshown = total - shownCount(shown);
  const canFold = showsAll && total > shownCount(preview);
  const fold = () => {
    onShowsAll(false);
    intent.scroll(body, { block: 'nearest' });
  };
  const row = isNumbered ? 'grid-cols-[2.75rem_0.875rem_minmax(0,1fr)] pr-4' : 'grid-cols-[1rem_minmax(0,1fr)] px-3';
  const indent = isNumbered ? 'pl-[3.625rem]' : 'pl-7';
  return <div ref={body} data-testid={testId} className={cn('scroll-mt-32', !isNumbered && 'bg-[color:var(--color-canvas)] py-2')}>
    <pre className="whitespace-pre-wrap font-mono text-label leading-body [overflow-wrap:anywhere]">
      {shown.map((line, at) => line.kind === 'gap'
        ? <span key={at} data-line-gap className="mx-3 flex items-center gap-2 text-[color:var(--color-text-tertiary)] before:flex-1 before:border-t before:border-dashed before:border-[color:var(--color-border-strong)] after:flex-1 after:border-t after:border-dashed after:border-[color:var(--color-border-strong)]"><span aria-hidden>···</span>{line.text ? <span className="min-w-0 truncate"><CodeLineText line={line.text} /></span> : null}</span>
        : <span key={at} data-line={line.kind} className={cn('grid', row, TONES[line.kind])}>{isNumbered ? <span aria-hidden className="select-none pr-2.5 text-right text-[color:var(--color-text-tertiary)]">{line.number}</span> : null}<span>{SIGNS[line.kind]}</span><span>{line.text ? <CodeLineText line={line.text} /> : ' '}</span></span>)}
    </pre>
    {cutNote && unshown === 0 ? <p className={cn('pr-3 pt-1.5 text-label text-[color:var(--color-status-warning)]', indent)}>{cutNote(total)}</p> : null}
    {unshown > 0 || canFold ? <RowButton size="sm" hoverInk="strong" className={cn('min-h-8 pr-3 text-label', indent)} onClick={() => (canFold ? fold() : onShowsAll(true))}>
      {canFold ? t('fewerLines') : t('moreLines', { count: unshown })}
    </RowButton> : null}
  </div>;
}
