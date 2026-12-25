import type { ReactNode, Ref } from 'react';
import { useTranslations } from 'use-intl';

import { Button } from '@/shared/ui';
import { Select } from '@/shared/ui/fields/select';

import { isAccountPair, offeredPairs, type AccountPair, type OrganizationCounts, type Selection } from '../../model/organization-lists';

export const ORGANIZATION_LIST_HEADING_ID = 'organization-list-heading';

const OVER_LIST = 'flex min-h-11 flex-none items-center gap-3 border-b border-[color:var(--color-divider)] py-1.5 pr-4 pl-6';

/**
 * One kind of record: its rows on the left, and beside them the whole document the chosen row is
 * of, each scrolling by itself; in a narrow page one over the other. Over the rows stands what
 * belongs to all of them: which pair of accounts, or the press that has set-aside records corrected.
 */
export function OrganizationRecords({ word, count, counts, selection, onSelect, repair, list, detail, scrollRef, listRef, detailRef }: {
  /** The pressed chip's word, which names the list for assistive technology. */
  word: string;
  count: number;
  counts: OrganizationCounts;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  /** Present while something set aside can be corrected. */
  repair: { blockedReason: string | null; onStart: () => void } | null;
  list: ReactNode;
  detail: ReactNode;
  scrollRef: Ref<HTMLDivElement>;
  listRef: Ref<HTMLDivElement>;
  detailRef: Ref<HTMLDivElement>;
}) {
  const t = useTranslations('organization');
  const pairs = selection === 'differ' || isAccountPair(selection) ? offeredPairs(counts, selection) : [];
  const pairWord = (pair: AccountPair) => `${t(`pairs.${pair}`)} ${counts.pairs[pair]}`;
  return (
    <div className="min-h-0 flex-1 @container/organization">
      <div ref={scrollRef} className="atlas-scroll-quiet h-full overflow-y-auto @[44rem]/organization:grid @[44rem]/organization:grid-cols-[22.5rem_minmax(0,1fr)] @[44rem]/organization:grid-rows-[minmax(0,1fr)] @[44rem]/organization:overflow-hidden">
        <div className="flex min-h-0 min-w-0 flex-col border-b border-[color:var(--color-border-strong)] bg-[color:var(--color-frame)] @[44rem]/organization:border-r @[44rem]/organization:border-b-0">
          <h2 id={ORGANIZATION_LIST_HEADING_ID} data-testid="organization-list-heading" className="sr-only">{word} {count}</h2>
          {pairs.length > 0 ? (
            <div data-testid="organization-pair-menu" className={OVER_LIST}>
              <Select
                quiet
                size="sm"
                ariaLabel={t('pairs.label')}
                value={selection}
                onChange={(value) => onSelect(value as Selection)}
                options={[{ value: 'differ', label: t('pairs.all') }, ...pairs.map((pair) => ({ value: pair, label: pairWord(pair) }))]}
                className="-ml-2"
              />
            </div>
          ) : null}
          {selection === 'problems' && repair ? (
            <div className={OVER_LIST}>
              <Button variant="outline" size="xs" data-testid="organization-repair" disabled={repair.blockedReason !== null} aria-describedby={repair.blockedReason ? 'organization-repair-blocked' : undefined} onClick={repair.onStart}>
                {t('repair')}
              </Button>
              {repair.blockedReason ? <p id="organization-repair-blocked" className="min-w-0 text-label leading-label text-pretty text-[color:var(--color-text-tertiary)]">{repair.blockedReason}</p> : null}
            </div>
          ) : null}
          <div ref={listRef} className="atlas-scroll-quiet min-h-0 min-w-0 flex-1 py-2.5 @[44rem]/organization:overflow-y-auto">{list}</div>
        </div>
        <div ref={detailRef} className="min-h-0 min-w-0 @[44rem]/organization:overflow-y-auto">{detail}</div>
      </div>
    </div>
  );
}
