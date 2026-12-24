import { useLocale, useTranslations } from 'use-intl';
import type { RecheckRow } from '../../model/recheck';
import type { PressPlace } from '../../model/recheck-desk';
import { rowKey, type RecheckTriage, type TierName, type TriageGroup } from '../../model/recheck-triage';
import { shortDate, useGroupTitle, useKindLabel } from './recheck-copy';

export interface Listed { key: string; tier: TierName; group: TriageGroup; row: RecheckRow }

/** Every row in the order the list draws them. O(rows). */
export function listedRows(triage: RecheckTriage): Listed[] {
  return [triage.first, triage.tidy].flatMap(({ tier, groups }) => groups.flatMap((group) => group.rows.map((row) => ({ key: rowKey(row), tier, group, row }))));
}

/** Where a press on a listed row is kept, so its line and Undo stay in the row's group. */
export function usePlaceOf(): (listed: Listed) => PressPlace {
  const titleOf = useGroupTitle();
  const kind = useKindLabel();
  const locale = useLocale();
  const t = useTranslations('changeBriefing.recheck');
  return ({ tier, group }) => {
    const meta = group.kind === 'change' && group.committedAt ? t('causeMeta', { kind: kind(group.type), date: shortDate(locale, new Date(group.committedAt)) }) : '';
    return { groupKey: group.key, tier, title: titleOf(group), meta };
  };
}
