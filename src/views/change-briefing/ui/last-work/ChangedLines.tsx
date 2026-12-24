import { useMemo } from 'react';
import { useTranslations } from 'use-intl';
import type { FinishedWork } from '@/shared/contract/git';
import { cn } from '@/shared/lib/cn';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import { Button, RowButton } from '@/shared/ui';
import { changeWithoutLines, patchLines, previewLines, shownCount, type PatchLine } from '../../model/patch-lines';
import { useFilePatch } from '../../model/use-file-patch';

const LINES_SHOWN = 12;
const NOTE = 'px-3 py-2.5 text-label text-[color:var(--color-text-secondary)]';
const TONES: Record<Exclude<PatchLine['kind'], 'gap'>, string> = {
  same: 'text-[color:var(--color-text-tertiary)]',
  added: 'bg-[color:var(--color-success-a12)] text-[color:var(--color-text-primary)]',
  removed: 'bg-[color:var(--color-danger-a12)] text-[color:var(--color-text-secondary)]',
};
const NO_LINES = { added: 'newEmpty', removed: 'goneEmpty', other: 'noLines' } as const;
const SIGNS = { same: ' ', added: '+', removed: '-' } as const;

/** The lines of one file that the work changed, in place under its row. */
export function ChangedLines({ work, path }: { work: FinishedWork; path: string }) {
  const t = useTranslations('changeBriefing');
  const { patch, readAgain } = useFilePatch(work, path);
  const [showsAll, setShowsAll] = useArrivalMemory(`last-work-lines:${work.tip}:${path}`, false);
  const text = patch?.patch ?? '';
  const lines = useMemo(() => patchLines(text), [text]);
  const preview = useMemo(() => previewLines(text, LINES_SHOWN), [text]);
  const shown = showsAll ? lines : preview;
  const unshown = shownCount(lines) - shownCount(shown);
  if (patch === null) return <p role="status" className={NOTE}>{t('patchLoading')}</p>;
  if (patch.status === 'unavailable' || patch.status === 'stale') return <div role="status" className={cn(NOTE, 'flex items-center justify-between gap-4')}>
    <p>{t('lastWork.linesUnread')}</p>
    <Button variant="outline" size="sm" onClick={() => { lookAtGitAgain(); readAgain(); }}>{t('patchRetry')}</Button>
  </div>;
  if (patch.status === 'withheld') return <p className={NOTE}>{t('patchWithheld')}</p>;
  if (patch.status === 'binary') return <p className={NOTE}>{t('patchBinary')}</p>;
  if (lines.length === 0) return <p className={NOTE}>{t(`lastWork.${NO_LINES[changeWithoutLines(text)]}`)}</p>;
  return <div data-testid="last-work-lines" className="bg-[color:var(--color-canvas)] py-2">
    <pre className="whitespace-pre-wrap font-mono text-label leading-body [overflow-wrap:anywhere]">
      {shown.map((line, at) => line.kind === 'gap'
        ? <span key={at} aria-hidden className="mx-3 flex items-center gap-2 text-[color:var(--color-text-tertiary)] before:flex-1 before:border-t before:border-dashed before:border-[color:var(--color-border-strong)] after:flex-1 after:border-t after:border-dashed after:border-[color:var(--color-border-strong)]">···</span>
        : <span key={at} data-line={line.kind} className={cn('grid grid-cols-[1rem_minmax(0,1fr)] px-3', TONES[line.kind])}><span>{SIGNS[line.kind]}</span><span>{line.text || ' '}</span></span>)}
    </pre>
    {unshown > 0 ? <RowButton size="sm" hoverInk="strong" className="min-h-8 pl-7 pr-3 text-label" onClick={() => setShowsAll(true)}>{t('lastWork.moreLines', { count: unshown })}</RowButton> : null}
    {patch.truncated && unshown === 0 ? <p className="px-3 pl-7 pt-1.5 text-label text-[color:var(--color-status-warning)]">{t('patchTruncated')}</p> : null}
  </div>;
}
