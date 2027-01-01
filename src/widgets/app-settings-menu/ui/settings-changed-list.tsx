import { Check } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { Button } from '@/shared/ui/controls/button';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { SettingsCatalogEntry, SettingValueName } from '@/shared/lib/settings/settings-entry';

import { settingsEntryOf } from '../model/catalog';
import { useNotKept } from '../model/new-task-values';
import type { SettingsSearchItem } from '../model/settings-search';
import { SettingsResetAllChanged } from './settings-search-controls';
import { useValueText } from './use-value-text';

/** The default's name and the value's now, or `null` where the entry cannot name them. */
function changedValues(entry: SettingsCatalogEntry | undefined): { from: SettingValueName | null; to: SettingValueName | null } {
  const value = entry?.preference?.value;
  if (!entry?.valueName || !value) return { from: null, to: null };
  return { from: entry.valueName(value.fallback), to: entry.valueName(value.read()) };
}

const resetsAlone = ({ id }: SettingsSearchItem) => settingsEntryOf(id)?.resetsAlone === true;

/**
 * The settings whose value differs from its default, each as "default → now" with its own reset,
 * then the one bulk reset. A row's name opens the setting in its pane.
 */
export function SettingsChangedList({
  items,
  query,
  listId,
  matchesInAll,
  onSearchAll,
  onOpen,
  onResetAll,
  onRowReset,
}: {
  items: readonly SettingsSearchItem[];
  query: string;
  listId: string;
  /** How many settings, changed or not, the query finds when it finds no changed one. */
  matchesInAll: number;
  onSearchAll: () => void;
  onOpen: (item: SettingsSearchItem) => void;
  onResetAll: () => void;
  /** After a row's reset, so focus can move on from the row that left. */
  onRowReset: (id: string) => void;
}) {
  const sheet = useTranslations('settingsSheet');
  const search = useTranslations('settingsSearch');
  const gathered = useTranslations('settingsGathered.kept');
  const notKept = useNotKept();
  const valueText = useValueText();
  const trimmed = query.trim();
  const name = (value: SettingValueName | null, otherwise: string) => (value ? valueText(value) : otherwise);

  // The heading, the field's count and the rows all read `items`, so a reset changes them in one frame.
  const resetRow = (item: SettingsSearchItem) => {
    settingsEntryOf(item.id)?.preference?.reset();
    onRowReset(item.id);
  };

  return (
    <section
      aria-labelledby={`${listId}-head`}
      className="grid min-w-0 content-start gap-3"
      data-testid={items.length === 0 ? undefined : 'app-settings-changed-list'}
    >
      <h3 id={`${listId}-head`} className="text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
        {sheet('changedHeading')}{' '}
        <span data-testid="app-settings-changed-count" className="font-mono font-normal tabular-nums text-[color:var(--color-text-tertiary)]">
          {items.length}
        </span>
      </h3>
      {items.length === 0 ? (
        <p
          id={listId}
          role="status"
          data-testid="app-settings-changed-empty"
          className="motion-row-in flex min-w-0 items-center gap-2 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-2)] px-4 py-3 text-body leading-body text-[color:var(--color-text-secondary)]"
        >
          {trimmed === '' ? <Check aria-hidden size={ICON_SIZE.sm} className="shrink-0 text-[color:var(--color-text-tertiary)]" /> : null}
          <span className="min-w-0 flex-1">{trimmed === '' ? sheet('changedEmpty') : sheet('changedEmptyQuery', { query: trimmed })}</span>
          {matchesInAll > 0 ? (
            <Button variant="outline" size="sm" data-testid="app-settings-search-all" onClick={onSearchAll}>
              {sheet('searchAll', { count: matchesInAll })}
            </Button>
          ) : null}
        </p>
      ) : (
        <>
          <ul
            id={listId}
            className="divide-y divide-[color:var(--color-divider)] overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-2)]"
          >
            {items.map((item) => {
              const { from, to } = changedValues(settingsEntryOf(item.id));
              const fromName = name(from, sheet('changedDefault'));
              const toName = name(to, sheet('changed'));
              return (
                <li
                  key={item.id}
                  data-setting-result={item.id}
                  className="grid min-w-0 items-center gap-x-4 gap-y-1 px-4 py-2.5 grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto]"
                >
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
                    className="flex min-w-0 items-baseline gap-2 text-body col-start-2 row-start-1"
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
                    onClick={() => resetRow(item)}
                    className="col-start-3 row-span-1"
                  >
                    {sheet('rowReset')}
                  </Button>
                </li>
              );
            })}
          </ul>
          {notKept ? <p role="alert" className="text-body text-[color:var(--color-text-primary)]">{gathered('notSaved')}</p> : null}
          <SettingsResetAllChanged
            onReset={items.every(resetsAlone) ? undefined : onResetAll}
            leavesSome={items.some(resetsAlone)}
          />
        </>
      )}
    </section>
  );
}
