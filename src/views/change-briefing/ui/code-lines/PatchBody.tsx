import { useMemo, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { RowButton } from '@/shared/ui';
import { patchLines, previewLines, shownCount, type PatchLine } from '../../model/patch-lines';

const TONES: Record<Exclude<PatchLine['kind'], 'gap'>, string> = {
  same: 'text-[color:var(--color-text-tertiary)]',
  added: 'bg-[color:var(--color-success-a12)] text-[color:var(--color-text-primary)]',
  removed: 'bg-[color:var(--color-danger-a12)] text-[color:var(--color-text-secondary)]',
};
const SIGNS = { same: ' ', added: '+', removed: '-' } as const;

/** The changed lines of one file: the first `previewed` that say what the change does, then all of them on a press. */
export function PatchBody({ patch, previewed, showsAll, onShowAll, cutNote, testId }: {
  patch: string;
  previewed: number;
  showsAll: boolean;
  onShowAll: () => void;
  /** Said under the last line when the patch itself is not the whole change. */
  cutNote?: (count: number) => ReactNode;
  testId: string;
}) {
  const t = useTranslations('changeBriefing.lastWork');
  const lines = useMemo(() => patchLines(patch), [patch]);
  const preview = useMemo(() => previewLines(patch, previewed), [patch, previewed]);
  const shown = showsAll ? lines : preview;
  const total = shownCount(lines);
  const unshown = total - shownCount(shown);
  return <div data-testid={testId} className="bg-[color:var(--color-canvas)] py-2">
    <pre className="whitespace-pre-wrap font-mono text-label leading-body [overflow-wrap:anywhere]">
      {shown.map((line, at) => line.kind === 'gap'
        ? <span key={at} aria-hidden className="mx-3 flex items-center gap-2 text-[color:var(--color-text-tertiary)] before:flex-1 before:border-t before:border-dashed before:border-[color:var(--color-border-strong)] after:flex-1 after:border-t after:border-dashed after:border-[color:var(--color-border-strong)]">···</span>
        : <span key={at} data-line={line.kind} className={cn('grid grid-cols-[1rem_minmax(0,1fr)] px-3', TONES[line.kind])}><span>{SIGNS[line.kind]}</span><span>{line.text || ' '}</span></span>)}
    </pre>
    {unshown > 0 ? <RowButton size="sm" hoverInk="strong" className="min-h-8 pl-7 pr-3 text-label" onClick={onShowAll}>{t('moreLines', { count: unshown })}</RowButton> : null}
    {cutNote && unshown === 0 ? <p className="px-3 pl-7 pt-1.5 text-label text-[color:var(--color-status-warning)]">{cutNote(total)}</p> : null}
  </div>;
}
