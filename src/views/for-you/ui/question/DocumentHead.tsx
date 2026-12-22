import { useTranslations } from 'use-intl';

import { topologyProjectAddress } from '@/entities/project';
import { Link } from '@/shared/ui/routing/link';

import { QUESTION_GROUP, type QuestionStanding } from '../../model/answer-turn';
import type { ForYouKeptRow, ForYouQuestionRow } from '../../model/for-you-row';
import { STAGE_LINK, StageHead } from '../stage-parts';

/** Which document the row sits in, and the way to it on the map; a narrow sheet drops the folder. */
export function DocumentHead({ row, detail, standing = 'asked' }: { row: ForYouKeptRow | ForYouQuestionRow; detail: string | null; standing?: QuestionStanding }) {
  const t = useTranslations('forYou');
  const cut = row.slug.lastIndexOf('/') + 1;
  return (
    <StageHead glyph="unknowns" name={t(QUESTION_GROUP[standing])} detail={detail}>
      <span title={row.slug} className="min-w-0 truncate text-label leading-label">
        <span className="font-mono">
          <span className="hidden @min-[1101px]/for-you:inline">{row.slug.slice(0, cut)}</span>
          {row.slug.slice(cut)}
        </span>
        {row.kind === 'question' && row.line !== null ? <span data-testid="for-you-line"> · {t('questionLine', { line: row.line })}</span> : null}
      </span>
      {/* A question whose document is gone too has no place on the map. */}
      {row.kind === 'question' && row.gone && row.document === null ? null : (
        <Link {...topologyProjectAddress(row.slug)} data-testid="for-you-map" className={STAGE_LINK}>
          {t('action.map')}
        </Link>
      )}
    </StageHead>
  );
}
