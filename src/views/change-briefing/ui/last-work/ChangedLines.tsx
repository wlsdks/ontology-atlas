import { useTranslations } from 'use-intl';
import type { FinishedWork } from '@/shared/contract/git';
import { cn } from '@/shared/lib/cn';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import { Button } from '@/shared/ui';
import { changeWithoutLines, patchLines } from '../../model/patch-lines';
import { useFilePatch } from '../../model/use-file-patch';
import { PatchBody } from '../code-lines/PatchBody';

const LINES_SHOWN = 12;
const NOTE = 'px-3 py-2.5 text-label text-[color:var(--color-text-secondary)]';
const NO_LINES = { added: 'newEmpty', removed: 'goneEmpty', other: 'noLines' } as const;
/** The lines of one file that the work changed, in place under its row. */
export function ChangedLines({ work, path }: { work: FinishedWork; path: string }) {
  const t = useTranslations('changeBriefing');
  const { patch, readAgain } = useFilePatch(work, path);
  const [showsAll, setShowsAll] = useArrivalMemory(`last-work-lines:${work.tip}:${path}`, false);
  const text = patch?.patch ?? '';
  if (patch === null) return <p role="status" className={NOTE}>{t('patchLoading')}</p>;
  if (patch.status === 'unavailable' || patch.status === 'stale') return <div role="status" className={cn(NOTE, 'flex items-center justify-between gap-4')}>
    <p>{t('lastWork.linesUnread')}</p>
    <Button variant="outline" size="sm" onClick={() => { lookAtGitAgain(); readAgain(); }}>{t('patchRetry')}</Button>
  </div>;
  if (patch.status === 'withheld') return <p className={NOTE}>{t('patchWithheld')}</p>;
  if (patch.status === 'binary') return <p className={NOTE}>{t('patchBinary')}</p>;
  if (patchLines(text).length === 0) return <p className={NOTE}>{t(`lastWork.${NO_LINES[changeWithoutLines(text)]}`)}</p>;
  return <PatchBody patch={text} previewed={LINES_SHOWN} showsAll={showsAll} onShowAll={() => setShowsAll(true)}
    cutNote={patch.truncated ? () => t('patchTruncated') : undefined} testId="last-work-lines" />;
}
