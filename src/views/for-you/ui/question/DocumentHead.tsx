import { useTranslations } from 'use-intl';

import { topologyProjectAddress } from '@/entities/project';
import { Link } from '@/shared/ui/routing/link';

import { conceptNameOf, type ForYouKeptRow, type ForYouQuestionRow } from '../../model/for-you-row';
import { STAGE_LINK, StageHead } from '../stage-parts';

/** Which concept the row is about, and the way to it on the map. */
export function DocumentHead({ row }: { row: ForYouKeptRow | ForYouQuestionRow }) {
  const t = useTranslations('forYou');
  return (
    <StageHead kind={row.kind} name={conceptNameOf(row)} detail={row.domain}>
      {/* A question whose document is gone too has no place on the map. */}
      {row.kind === 'question' && row.gone && row.document === null ? null : (
        <Link {...topologyProjectAddress(row.slug)} data-testid="for-you-map" className={STAGE_LINK}>
          {t('action.map')}
        </Link>
      )}
    </StageHead>
  );
}
