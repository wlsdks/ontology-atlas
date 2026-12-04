import { useTranslations } from 'use-intl';

import { controlClass } from '@/shared/ui';
import type { OrganizationMapDocument } from '@/widgets/organization-map';

import type { HandRefusal } from '../model/hand-refusal';

/**
 * A refusal in plain words: its sentence, for a taken title the document carrying it with Show it,
 * and under a general sentence the raw code in small text, so a report to the maintainers carries
 * it. A code is never the only thing shown.
 */
export function HandRefusalText({
  refusal,
  taken,
  onShowTaken,
}: {
  refusal: HandRefusal;
  /** The document a `title-taken` refusal names, when the map draws it. */
  taken?: OrganizationMapDocument | null;
  onShowTaken?: (slug: string) => void;
}) {
  const t = useTranslations('organization');
  const sentence =
    refusal.sentence === 'titleTaken'
      ? taken
        ? t('map.hand.refusal.titleTaken', { type: t(`types.${taken.type}`), title: taken.title })
        : t('map.hand.refusal.titleTakenUnnamed')
      : t(`map.hand.refusal.${refusal.sentence}`);
  return (
    <span data-testid="organization-map-hand-refusal" data-refusal={refusal.sentence} className="flex flex-col items-start gap-1">
      <span>{sentence}</span>
      {taken && onShowTaken ? (
        <button
          type="button"
          data-testid="organization-map-hand-show-taken"
          onClick={() => onShowTaken(taken.slug)}
          className={controlClass({ shape: 'link', size: 'sm', tone: 'accent' })}
        >
          {t('map.hand.showIt')}
        </button>
      ) : null}
      {refusal.code ? (
        <span data-testid="organization-map-hand-refusal-code" className="break-all text-caption leading-caption text-[color:var(--color-text-tertiary)]">
          {t('map.hand.codeLabel', { code: refusal.code })}
        </span>
      ) : null}
    </span>
  );
}
