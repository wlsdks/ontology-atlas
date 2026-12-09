import { cn } from '@/shared/lib/cn';
import { CONTROL_DISABLED_CLASS } from '@/shared/ui/control-class';

import { fileMarks } from '../lib/file-marks';
import type { PermissionCounts } from '../model/harness-setup';
import { HarnessFileMarks } from './HarnessFileMarks';
import { categorySize, type SetupCategory } from './HarnessItemList';
import { HarnessPermissionBar } from './HarnessPermissionBar';
import type { TranslateFn } from './harness-setup-item';

const FOCUS_RING =
  'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

function permissionTotals(category: SetupCategory): PermissionCounts | null {
  const lists = category.items.flatMap((item) => (item.permissionCounts ? [item.permissionCounts] : []));
  if (lists.length === 0) return null;
  return lists.reduce((sum, counts) => ({ allow: sum.allow + counts.allow, ask: sum.ask + counts.ask, deny: sum.deny + counts.deny }));
}

/**
 * One category of a stage: its name, its count, and a mark per item (permission rules draw their
 * three lists as one bar instead). A category with nothing in it keeps its place, dashed, so the
 * strip never reflows under a filter and a missing kind of file reads as a fact.
 */
export function HarnessStageCell({
  category,
  problemKeys,
  selected,
  focusable,
  compact,
  onSelect,
  t,
}: {
  category: SetupCategory;
  problemKeys: ReadonlySet<string>;
  selected: boolean;
  focusable: boolean;
  compact: boolean;
  onSelect: (key: string) => void;
  t: TranslateFn;
}) {
  const size = categorySize(category);
  const empty = size === 0;
  const permissions = category.id === 'permissions' ? permissionTotals(category) : null;
  return (
    <li role="none" className="min-w-0">
      <button
        type="button"
        role="option"
        aria-selected={selected}
        tabIndex={focusable ? 0 : -1}
        disabled={empty}
        data-option-key={category.key}
        data-harness-group={category.id}
        className={cn(
          'grid h-full w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] content-start gap-x-2 gap-y-1.5 rounded-card border px-2.5 py-2 text-left text-label',
          'transition-[background-color,border-color] duration-[var(--motion-fast)] ease-[var(--motion-ease)] motion-reduce:transition-none',
          FOCUS_RING,
          CONTROL_DISABLED_CLASS,
          empty
            ? 'border-dashed border-[color:var(--color-border-soft)] bg-transparent'
            : selected
              ? 'border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-3)]'
              : category.problems > 0
                ? 'border-[color:var(--color-amber-source-a35)] bg-[color:var(--color-overlay-1)] hover:bg-[color:var(--color-overlay-2)]'
                : 'border-transparent bg-[color:var(--color-overlay-1)] hover:bg-[color:var(--color-overlay-2)]',
          selected && category.problems > 0 && 'border-[color:var(--color-amber-source-a35)]',
        )}
        onClick={() => onSelect(category.key)}
      >
        <span
          className={cn(
            'truncate',
            empty
              ? 'text-[color:var(--color-text-quaternary)]'
              : selected
                ? 'text-[color:var(--color-text-primary)]'
                : 'text-[color:var(--color-text-secondary)]',
          )}
        >
          {t(`groups.${category.id}`)}
        </span>
        <span
          data-harness-group-count
          className={cn('text-right tabular-nums', empty ? 'text-[color:var(--color-text-quaternary)]' : 'text-[color:var(--color-text-primary)]')}
        >
          {size}
        </span>
        {category.problems > 0 ? <span className="sr-only">{t('loop.problemCount', { count: category.problems })}</span> : null}
        <span className="col-span-2 flex min-w-0 flex-col gap-1.5">
          {permissions ? (
            <HarnessPermissionBar counts={permissions} hideZero={compact} t={t} />
          ) : (
            <HarnessFileMarks
              marks={fileMarks(category.items, problemKeys, category.count ?? category.items.length)}
              strong={selected}
              missingTitle={t('hookMissing')}
            />
          )}
        </span>
      </button>
    </li>
  );
}
