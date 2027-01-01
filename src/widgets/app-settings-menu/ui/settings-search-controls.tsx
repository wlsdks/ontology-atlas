import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { controlClass } from '@/shared/ui/control-class';
import { Chip } from '@/shared/ui/controls/controls';
import { Input } from '@/shared/ui/fields/input';

import { settingsEntryOf } from '../model/catalog';
import type { SettingsSearchItem } from '../model/settings-search';
import { ArmedChip } from '@/shared/ui/controls/armed-chip';
import { useValueText } from './use-value-text';

export function useSettingsSearchCursor(ordered: readonly SettingsSearchItem[]) {
  const [cursor, setCursor] = useState<{ key: string; index: number }>({ key: '', index: 0 });
  const key = ordered.map((item) => item.id).join('|');
  const index = cursor.key === key ? Math.min(cursor.index, Math.max(ordered.length - 1, 0)) : 0;
  const move = useCallback(
    (delta: 1 | -1) => {
      if (ordered.length === 0) return;
      setCursor({ key, index: (index + delta + ordered.length) % ordered.length });
    },
    [index, key, ordered.length],
  );
  const point = useCallback((id: string) => {
    const at = ordered.findIndex((item) => item.id === id);
    if (at >= 0) setCursor({ key, index: at });
  }, [key, ordered]);
  return { active: ordered[index] ?? null, move, point };
}

function settingsResultOptionId(listId: string, id: string): string {
  return `${listId}-${id}`;
}

export function SettingsSearchField({
  value,
  onValueChange,
  listId,
  activeId,
  expanded,
  onMove,
  onOpen,
  inputRef,
  trailing,
}: {
  value: string;
  onValueChange: (next: string) => void;
  listId: string;
  activeId: string | null;
  expanded: boolean;
  onMove: (delta: 1 | -1) => void;
  onOpen: () => void;
  inputRef?: Ref<HTMLInputElement>;
  /** A control set inside the field's end, such as the changed-only toggle. */
  trailing?: ReactNode;
}) {
  const t = useTranslations('settingsSearch');
  const trailingRef = useRef<HTMLDivElement>(null);
  const hasTrailing = trailing != null;
  // The typed text stops where the trailing control starts, whatever its width in this language and text size.
  const [trailingWidthPx, setTrailingWidthPx] = useState(0);
  useLayoutEffect(() => {
    const element = trailingRef.current;
    if (!element) return undefined;
    const measure = () => setTrailingWidthPx(element.getBoundingClientRect().width);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasTrailing]);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      onMove(event.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (event.key === 'Enter') {
      if (isImeComposing(event) || !activeId) return;
      event.preventDefault();
      onOpen();
      return;
    }
    if (event.key === 'Escape' && value !== '') {
      event.preventDefault();
      event.stopPropagation();
      onValueChange('');
    }
  };
  return (
    <div className="relative min-w-0">
      <Input
        ref={inputRef}
        type="search"
        size="md"
        aria-label={t('label')}
        placeholder={t('placeholder')}
        role="combobox"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeId ? settingsResultOptionId(listId, activeId) : undefined}
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        onKeyDown={onKeyDown}
        data-testid="app-settings-search"
        style={trailing ? { paddingInlineEnd: `calc(${trailingWidthPx}px + 0.5rem)` } : undefined}
      />
      {trailing ? <div ref={trailingRef} className="absolute inset-y-0 right-1 flex items-center">{trailing}</div> : null}
    </div>
  );
}

/**
 * Narrows the sheet to the settings whose value differs from its default, across every pane. It
 * sits inside the search field because it filters the same list the search does.
 */
export function SettingsChangedOnlyToggle({
  on,
  count,
  onToggle,
}: {
  on: boolean;
  count: number;
  onToggle: () => void;
}) {
  const t = useTranslations('settingsSheet');
  return (
    <Chip
      size="xs"
      tone={on ? 'strong' : 'default'}
      active={on}
      hoverInk="strong"
      hoverBorder="strong"
      aria-pressed={on}
      onClick={onToggle}
      data-testid="app-settings-changed-only"
      className={cn(
        'whitespace-nowrap',
        on
          ? 'border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-3)]'
          : 'border-transparent bg-[color:var(--color-overlay-2)]',
      )}
    >
      <span className="min-w-0 truncate">{t('changedHeading')}</span>
      <span data-testid="app-settings-changed-only-count" className="shrink-0 font-mono tabular-nums">{count}</span>
    </Chip>
  );
}

/** The one bulk action of the changed list, with the sentence that says what it leaves alone. */
export function SettingsResetAllChanged({ onReset, leavesSome }: { onReset: (() => void) | undefined; leavesSome: boolean }) {
  const t = useTranslations('settingsSheet');
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2" data-testid="app-settings-reset-all">
      <p className="min-w-0 flex-1 basis-64 text-body leading-body text-pretty text-[color:var(--color-text-tertiary)]">
        {onReset ? t('resetAllCaption') : null}{onReset && leavesSome ? ' ' : null}{leavesSome ? t('resetAllLeaves') : null}
      </p>
      {onReset ? (
        <ArmedChip
          label={t('resetAll')}
          armedLabel={t('resetAllArmed')}
          onConfirm={onReset}
          testId="app-settings-reset-all-action"
        />
      ) : null}
    </div>
  );
}

/** The value a setting holds now, where the catalog can name it. */
function CurrentValue({ settingId }: { settingId: string }) {
  const valueText = useValueText();
  const entry = settingsEntryOf(settingId);
  const value = entry?.preference?.value;
  const name = value && entry.valueName?.(value.read());
  if (!name) return null;
  return (
    <span data-testid={`app-settings-result-value-${settingId}`} className="max-w-1/2 shrink-0 truncate text-body text-[color:var(--color-text-secondary)]">
      {valueText(name)}
    </span>
  );
}

/** What the words found, best match first, each with its pane and the value it holds now. */
export function SettingsSearchResults({
  query,
  items,
  listId,
  activeId,
  onOpen,
  onPoint,
}: {
  query: string;
  items: readonly SettingsSearchItem[];
  listId: string;
  activeId: string | null;
  onOpen: (item: SettingsSearchItem) => void;
  onPoint: (id: string) => void;
}) {
  const t = useTranslations('settingsSearch');
  if (items.length === 0) {
    return (
      <p
        id={listId}
        role="status"
        data-testid="app-settings-search-empty"
        className="px-3 text-body leading-body text-[color:var(--color-text-tertiary)]"
      >
        {t('empty', { query: query.trim() })}
      </p>
    );
  }
  const placeOf = ({ opensLabel, ownerName, sectionLabel }: SettingsSearchItem) => {
    if (opensLabel) return t('opens', { place: opensLabel });
    return ownerName ? t('where', { section: sectionLabel, scope: ownerName }) : sectionLabel;
  };
  return (
    <div
      id={listId}
      role="listbox"
      aria-label={t('results')}
      className="min-w-0 divide-y divide-[color:var(--color-divider)] overflow-hidden rounded-card bg-[color:var(--color-overlay-2)]"
      data-testid="app-settings-search-results"
    >
      {items.map((item) => (
        <div
          key={item.id}
          id={settingsResultOptionId(listId, item.id)}
          role="option"
          aria-selected={item.id === activeId}
          data-setting-result={item.id}
          onMouseMove={() => onPoint(item.id)}
          onClick={() => onOpen(item)}
          className={controlClass({
            shape: 'row',
            size: 'md',
            tone: 'muted',
            active: item.id === activeId,
            hoverInk: 'strong',
            hoverSurface: 'lift',
            className: 'min-h-14 cursor-pointer gap-3 rounded-none px-4 py-2',
          })}
        >
          <span className="min-w-0 flex-1 text-left">
            <span className="block text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{item.label}</span>
            <span className="mt-0.5 block text-body leading-body text-[color:var(--color-text-tertiary)]">{placeOf(item)}</span>
          </span>
          <CurrentValue settingId={item.id} />
        </div>
      ))}
    </div>
  );
}
