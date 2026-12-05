import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui';

import { isAccountPair, type Selection } from '../model/organization-lists';
import { BASIS_ICON, type BasisName } from '@/widgets/organization-claim';

export const ORGANIZATION_LIST_HEADING_ID = 'organization-list-heading';

function MarkName({ basis }: { basis: BasisName }) {
  const t = useTranslations('organization');
  const Icon = BASIS_ICON[basis];
  return (
    <span className="inline-flex items-center gap-1">
      <Icon size={14} strokeWidth={1.75} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
      <span>{t(basis)}</span>
    </span>
  );
}

/**
 * What the list shows and how many, named as the drawing names it: a pair's two marks with the
 * unequal sign between, a figure's name, or the documents. It is the list's accessible name. The
 * control at its right end shows every document instead.
 */
export function OrganizationListHeading({ selection, count, onShowEverything }: {
  selection: Selection;
  count: number;
  onShowEverything: () => void;
}) {
  const t = useTranslations('organization');
  const everything = selection === 'everything';
  let name: ReactNode;
  if (isAccountPair(selection)) {
    const [left, right] = selection.split('-') as [BasisName, BasisName];
    name = (
      <>
        <MarkName basis={left} />
        <span className="text-[color:var(--color-text-tertiary)]">≠</span>
        <MarkName basis={right} />
      </>
    );
  } else if (selection === 'paper') name = t('paperOutOfDate');
  else if (selection === 'problems') name = t('setAsideList');
  else if (everything) name = t('documents');
  else name = t(selection);
  return (
    <div className="flex min-w-0 items-center justify-between gap-3 px-2">
      <h2
        id={ORGANIZATION_LIST_HEADING_ID}
        data-testid="organization-list-heading"
        className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]"
      >
        {name}
        <span className="tabular-nums text-[color:var(--color-text-secondary)]">{count}</span>
      </h2>
      <button
        type="button"
        data-testid="organization-everything"
        aria-pressed={everything}
        onClick={onShowEverything}
        className={controlClass({
          shape: 'chip',
          size: 'sm',
          active: everything,
          className: cn('flex-none whitespace-nowrap', !everything && 'text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)]'),
        })}
      >
        {t('showEverything')}
      </button>
    </div>
  );
}
