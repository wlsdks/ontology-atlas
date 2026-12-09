import { useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { Button } from '@/shared/ui/controls/button';

import { settingsEntryOf } from '../model/catalog';
import type { SettingsCatalogEntry, SettingValueName } from '../model/catalog/settings-catalog-entry';
import type { SettingsSearchItem } from '../model/settings-search';
import { SettingsResetAllChanged } from './settings-search-controls';

/** The default's name and the value's now, or `null` where the entry cannot name them. */
function changedValues(entry: SettingsCatalogEntry | undefined): { from: SettingValueName | null; to: SettingValueName | null } {
  const value = entry?.preference?.value;
  if (!entry?.valueName || !value) return { from: null, to: null };
  return { from: entry.valueName(value.fallback), to: entry.valueName(value.read()) };
}

/** One drawn row: the setting and its two value names, kept as drawn while a reset row leaves. */
interface ChangedRow {
  item: SettingsSearchItem;
  fromName: string;
  toName: string;
}

/** A row whose setting was just reset, at the place it held, drawn until its exit ends. */
interface LeavingRow {
  row: ChangedRow;
  index: number;
}

/** The listed rows with each leaving row back at its place; O(rows × leaving). */
function rowsWithLeaving(rows: readonly ChangedRow[], leaving: readonly LeavingRow[]): { row: ChangedRow; leaving: boolean }[] {
  const listed = new Set(rows.map((row) => row.item.id));
  const merged = rows.map((row) => ({ row, leaving: false }));
  for (const gone of [...leaving].sort((a, b) => a.index - b.index)) {
    if (listed.has(gone.row.item.id)) continue;
    merged.splice(Math.min(gone.index, merged.length), 0, { row: gone.row, leaving: true });
  }
  return merged;
}

/**
 * The settings whose value differs from its default, each as "default → now" with its own reset,
 * then the one bulk reset. A row's name opens the setting in its pane.
 */
export function SettingsChangedList({
  items,
  query,
  listId,
  onOpen,
  onResetAll,
  onRowReset,
}: {
  items: readonly SettingsSearchItem[];
  query: string;
  listId: string;
  onOpen: (item: SettingsSearchItem) => void;
  onResetAll: () => void;
  /** After a row's reset, so focus can move on from the row that left. */
  onRowReset: (id: string) => void;
}) {
  const sheet = useTranslations('settingsSheet');
  const search = useTranslations('settingsSearch');
  const t = useTranslations();
  const reducedMotion = usePrefersReducedMotion();
  const [leaving, setLeaving] = useState<readonly LeavingRow[]>([]);
  const trimmed = query.trim();
  const name = (value: SettingValueName | null, otherwise: string) => (value ? t(value.key, value.values) : otherwise);
  const rows: ChangedRow[] = items.map((item) => {
    const { from, to } = changedValues(settingsEntryOf(item.id));
    return { item, fromName: name(from, sheet('changedDefault')), toName: name(to, sheet('changed')) };
  });
  const drawn = rowsWithLeaving(rows, leaving);
  // The last rows' reset empties the list: the whole list leaves as one, then the empty line arrives.
  const emptying = rows.length === 0 && drawn.length > 0;

  const resetRow = (row: ChangedRow, index: number) => {
    flushSync(() => {
      if (!reducedMotion) setLeaving((current) => [...current, { row, index }]);
      settingsEntryOf(row.item.id)?.preference?.reset();
    });
    onRowReset(row.item.id);
  };

  if (drawn.length === 0) {
    return (
      <p
        id={listId}
        role="status"
        data-testid="app-settings-changed-empty"
        className="motion-row-in text-body leading-body text-[color:var(--color-text-tertiary)]"
      >
        {trimmed === '' ? sheet('changedEmpty') : sheet('changedEmptyQuery', { query: trimmed })}
      </p>
    );
  }

  return (
    <section
      aria-labelledby={`${listId}-head`}
      className={cn('grid min-w-0 content-start gap-3', emptying && 'motion-row-out pointer-events-none')}
      inert={emptying || undefined}
      data-testid="app-settings-changed-list"
      onAnimationEnd={(event) => {
        if (emptying && event.target === event.currentTarget) setLeaving([]);
      }}
    >
      <h3 id={`${listId}-head`} className="text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
        {sheet('changedHeading')}{' '}
        <span className="font-mono font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{emptying ? drawn.length : rows.length}</span>
      </h3>
      <ul
        id={listId}
        className="divide-y divide-[color:var(--color-divider)] overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-2)]"
      >
        {drawn.map(({ row, leaving: isLeaving }, index) => {
          const { item, fromName, toName } = row;
          return (
            <li
              key={item.id}
              data-setting-result={isLeaving ? undefined : item.id}
              data-leaving={isLeaving || undefined}
              inert={isLeaving || undefined}
              aria-hidden={isLeaving || undefined}
              className={cn('grid min-w-0 grid-rows-[1fr]', isLeaving && !emptying && 'motion-row-collapse-out pointer-events-none')}
              onAnimationEnd={(event) => {
                if (!isLeaving || event.target !== event.currentTarget) return;
                setLeaving((current) => current.filter((gone) => gone.row.item.id !== item.id));
              }}
            >
              <div className="grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 overflow-hidden px-4 py-2.5 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto]">
              <button
                type="button"
                onClick={() => onOpen(item)}
                data-testid={`app-settings-changed-open-${item.id}`}
                className="min-w-0 rounded-micro text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
              >
                <span className="block truncate text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] hover:underline">
                  {item.label}
                </span>
                <span className="block truncate text-label leading-label text-[color:var(--color-text-quaternary)]">
                  {search('where', { section: item.sectionLabel, scope: item.scopeLabel })}
                </span>
              </button>
              <p
                data-testid={`app-settings-changed-value-${item.id}`}
                aria-label={sheet('changedValueAria', { from: fromName, to: toName })}
                className="col-start-1 row-start-2 flex min-w-0 items-baseline gap-2 text-body md:col-start-2 md:row-start-1"
              >
                <span className="truncate text-[color:var(--color-text-quaternary)] line-through decoration-[color:var(--color-text-quaternary)]">{fromName}</span>
                <span aria-hidden className="text-[color:var(--color-text-quaternary)]">→</span>
                <span className="truncate font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{toName}</span>
              </p>
              <Button
                variant="outline"
                size="sm"
                data-testid={`app-settings-changed-reset-${item.id}`}
                aria-label={sheet('resetRow', { setting: item.label })}
                onClick={() => resetRow(row, index)}
                className="col-start-2 row-span-2 row-start-1 md:col-start-3 md:row-span-1"
              >
                {sheet('rowReset')}
              </Button>
              </div>
            </li>
          );
        })}
      </ul>
      <SettingsResetAllChanged onReset={onResetAll} />
    </section>
  );
}
