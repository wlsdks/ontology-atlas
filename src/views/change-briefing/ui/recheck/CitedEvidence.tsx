import { useMemo, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import type { CitedCode } from '@/shared/contract/document-recheck';
import { cn } from '@/shared/lib/cn';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import type { RecheckRow } from '../../model/recheck';
import { citedCount } from '../../model/review-queue';
import type { RecheckBoard } from '../../model/use-recheck-board';
import { ChangedFiles } from './ChangedFiles';
import { ChangedPlace, isPlaceUnchanged, PlaceNote, UnchangedPlace } from './CitedPlaces';
import { EVIDENCE_GUTTER, SIDE_SCROLL } from './code-question-layout';
import { CommitsSince } from './CommitsSince';

/** How much of the evidence changed, in one sentence. */
export function useEvidenceSentence(row: RecheckRow, code: CitedCode | null, isUnread: boolean): string {
  const t = useTranslations('changeBriefing.review');
  const count = citedCount(code ?? undefined);
  if (row.pathGone) return t('evidence.gone');
  if (isUnread) return t('evidence.unread');
  if (count === null) return t('evidence.noLines');
  if (count.changed > 0) return t(count.changed === count.total ? 'evidence.all' : 'evidence.some', count);
  return count.added > 0 ? t('evidence.added', count) : t('evidence.same', count);
}

/** The side the code stands on, in a scroller of its own beside the text. */
export function CodeSide({ scrollKey, children }: { scrollKey: string; children: ReactNode }) {
  const t = useTranslations('changeBriefing.review');
  const scroller = useKeptScroll<HTMLElement>(scrollKey);
  return <div data-testid="review-code" className="flex min-w-0 flex-col border-[color:var(--color-divider)] bg-[color:var(--color-panel)] @min-[60rem]/code:min-h-0 @min-[60rem]/code:border-l @max-[60rem]/code:border-t">
    <section ref={scroller} aria-label={t('codeLabel')} tabIndex={0} className={cn('atlas-scroll-quiet flex-1 outline-offset-[-2px]', SIDE_SCROLL)}>{children}</section>
  </div>;
}

/**
 * What the description was written from, since it was last checked: the cited lines nobody touched folded
 * away, the commits, then the cited lines that changed, or every change of its files where none of those did.
 */
export function CitedEvidence({ row, board, code, isRead, scrollKey }: { row: RecheckRow; board: RecheckBoard; code: CitedCode | null; isRead: boolean; scrollKey: string }) {
  const recheck = useTranslations('changeBriefing.recheck');
  const changes = board.changesOf(row);
  const { kept, changed, isUntouched } = useMemo(() => {
    const places = code?.places ?? [];
    return {
      kept: places.filter(isPlaceUnchanged),
      // The most changed place first: it is the likeliest to answer.
      changed: places.filter((place) => !isPlaceUnchanged(place)).sort((one, other) => other.changed + other.added - one.changed - one.added),
      isUntouched: places.every((place) => place.changed + place.added === 0),
    };
  }, [code]);
  const placeKey = ({ path, start }: { path: string; start: number }) => `${path}:${start}`;
  return <CodeSide scrollKey={scrollKey}>
    {isRead ? <>
      {kept.map((place) => <UnchangedPlace key={placeKey(place)} place={place} />)}
      <CommitsSince row={row} board={board} code={code} />
      {changed.map((place) => <ChangedPlace key={placeKey(place)} place={place} comparedAt={code!.comparedAt} />)}
      {row.pathGone && changed.length === 0 ? <PlaceNote path={row.path!}>{recheck('fileGone')}</PlaceNote> : null}
      {changes !== null && isUntouched ? <ChangedFiles changes={changes} /> : null}
    </> : <p role="status" className={cn(EVIDENCE_GUTTER, 'py-3 text-body text-[color:var(--color-text-secondary)]')}>{recheck('linesReading')}</p>}
  </CodeSide>;
}
