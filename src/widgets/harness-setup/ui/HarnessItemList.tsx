import type { KeyboardEvent } from 'react';

import { cn } from '@/shared/lib/cn';
import { RowButton } from '@/shared/ui';
import { badgeClass } from '@/shared/ui/badge-class';

import { fileMarkKind, type ProblemKinds } from '../lib/file-marks';
import { groupTally, type SetupGroupId, type SetupItem, type SetupProblem, type SetupSectionId } from '../model/harness-setup';
import { HarnessFileMark } from './HarnessFileMarks';
import { HarnessToolGlyphs } from './HarnessToolGlyphs';
import { formatBytes, shortLabel } from './harness-setup-format';
import { statusTags, tagText, WARNING_BADGE, type TranslateFn } from './harness-setup-item';

const COUNT = 'shrink-0 text-label tabular-nums text-[color:var(--color-text-tertiary)]';

/** Entering rows stagger up to this many; the rest arrive with the last. */
const STAGGERED_ROWS = 8;

export interface SetupCategory {
  key: string;
  id: SetupGroupId;
  items: readonly SetupItem[];
  bytes: number;
  problems: number;
  /** Hooks from every settings file, when the app read them; the items count otherwise. */
  count?: number;
  /** Nothing of this kind under any tool filter: named once in the stage's "None" line, not drawn as a cell. */
  absent?: boolean;
}

export function categorySize(category: SetupCategory): number {
  return category.count ?? groupTally(category.items);
}

export interface SetupArea {
  id: SetupSectionId;
  total: number;
  problems: number;
  /** The first problem among the stage's items, which its badge selects. */
  firstProblem: SetupProblem | null;
  categories: readonly SetupCategory[];
  aside: readonly SetupCategory[];
}

/**
 * Arrow keys, Home and End move the selection inside one pane; the pane's options may span several
 * listboxes, as the strip's three stages do, so Tab still reaches the pane once. A frame leaving on
 * a swap is inert and holds no option.
 */
export function moveInPane(event: KeyboardEvent<HTMLElement>, onMove: (key: string) => void) {
  const target = event.target as HTMLElement;
  if (target.getAttribute('role') !== 'option') return;
  const options = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]:not(:disabled)')].filter(
    (option) => !option.closest('[inert]'),
  );
  const index = options.indexOf(target);
  const last = options.length - 1;
  const next =
    event.key === 'ArrowDown' || event.key === 'ArrowRight' ? Math.min(index + 1, last)
    : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? Math.max(index - 1, 0)
    : event.key === 'Home' ? 0
    : event.key === 'End' ? last
    : null;
  if (next === null || index < 0) return;
  event.preventDefault();
  const option = options[next];
  const key = option?.dataset.optionKey;
  if (!option || !key) return;
  onMove(key);
  option.focus();
}

/**
 * Long names lose their folder first, then the start of the file's own name, so the ending and the
 * extension stay readable (`…-unsafe-git.sh`). The tail is cut at its start inside an isolated
 * right-to-left box, which keeps the name's own order.
 */
function MiddleTruncated({ label, className }: { label: string; className: string }) {
  const tail = fileNameOf(label);
  return (
    <span title={label} className={cn('flex min-w-0 font-mono', className)}>
      <span className="min-w-0 shrink-[1000] truncate">{label.slice(0, label.length - tail.length)}</span>
      <span dir="rtl" className="min-w-0 truncate whitespace-pre text-left">
        <bdi dir="ltr">{tail}</bdi>
      </span>
    </span>
  );
}

function fileNameOf(label: string): string {
  return label.slice(label.lastIndexOf('/') + 1);
}

export interface ItemOption {
  item: SetupItem;
  parent: SetupItem | null;
}

export function optionsOf(items: readonly SetupItem[]): ItemOption[] {
  return items.flatMap((item) => [{ item, parent: null }, ...(item.files ?? []).map((file) => ({ item: file, parent: item }))]);
}

function optionLabel({ item, parent }: ItemOption): string {
  return parent ? item.path.slice(parent.label.length + 1) : shortLabel(item.label);
}

/** The neutral statuses a row names in words after its event and tools; the warning stands as a badge. */
function neutralStatus(item: SetupItem, t: TranslateFn): string[] {
  return statusTags(item)
    .filter((tag) => !tag.warning)
    .map((tag) => tagText(tag, item, t).text);
}

/** The row's one warning: the problem the model found, else a warning status of the item. */
function warningOf(item: SetupItem, problemKinds: ProblemKinds, t: TranslateFn): { key: string; text: string } | null {
  if (problemKinds.get(item.key) === 'codex-cap') return { key: 'cap', text: t('capOver') };
  const warning = statusTags(item).find((tag) => tag.warning);
  return warning ? { key: warning.key, text: tagText(warning, item, t).text } : null;
}

function WarningBadge({ warning }: { warning: { key: string; text: string } }) {
  return (
    <span data-harness-status={warning.key} className={badgeClass({ shape: 'tag', className: cn('shrink-0 whitespace-nowrap', WARNING_BADGE) })}>
      {warning.text}
    </span>
  );
}

interface ListProps {
  labelledBy: string;
  options: readonly ItemOption[];
  selectedKey: string | null;
  problemKinds: ProblemKinds;
  showTools: boolean;
  showMarks: boolean;
  onSelect: (key: string) => void;
  t: TranslateFn;
}

/**
 * The selected category's items: a mark, the name, the warning or the size, and under it the event,
 * the tools that read it and its other statuses. Rows of one height, staggered in as the list arrives.
 */
export function HarnessItemList({ labelledBy, options, selectedKey, problemKinds, showTools, showMarks, onSelect, t }: ListProps) {
  return (
    <ul role="listbox" aria-labelledby={labelledBy} className="flex flex-col gap-0.5">
      {options.map((option, index) => {
        const { item, parent } = option;
        const selected = item.key === selectedKey;
        const neutral = neutralStatus(item, t);
        const warning = warningOf(item, problemKinds, t);
        return (
          <li
            role="none"
            key={item.key}
            className="motion-stagger-in"
            style={{ ['--motion-stagger-index' as string]: Math.min(index, STAGGERED_ROWS - 1) }}
          >
            <RowButton
              role="option"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              data-option-key={item.key}
              data-harness-item={item.key}
              data-harness-problem-item={problemKinds.has(item.key) || undefined}
              active={selected}
              hoverSurface="lift"
              size="md"
              onClick={() => onSelect(item.key)}
              className={cn(
                'grid h-13 w-full grid-cols-[0.875rem_minmax(0,1fr)_auto] content-center items-center gap-x-2.5 gap-y-0.5 py-1.5',
                parent && 'pl-7',
              )}
            >
              <HarnessFileMark kind={fileMarkKind(item, problemKinds)} strong={selected} />
              <MiddleTruncated
                label={optionLabel(option)}
                className={cn('text-body', selected ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}
              />
              <span className="flex justify-end">
                {warning ? <WarningBadge warning={warning} /> : null}
                {!warning && item.bytes !== null ? (
                  <span className={cn(COUNT, 'font-mono')}>{formatBytes(item.bytes)}</span>
                ) : null}
              </span>
              <span className="col-start-2 col-end-4 flex min-w-0 items-center gap-x-1.5 overflow-hidden whitespace-nowrap text-label text-[color:var(--color-text-tertiary)]">
                {item.events ? <span className="shrink-0 font-mono">{item.events}</span> : null}
                {item.events && showTools && !parent && item.tools.length > 0 ? <span aria-hidden>·</span> : null}
                {showTools && !parent ? <HarnessToolGlyphs tools={item.tools} showMarks={showMarks} /> : null}
                {neutral.length > 0 ? <span className="min-w-0 truncate">{neutral.join(' · ')}</span> : null}
              </span>
            </RowButton>
          </li>
        );
      })}
    </ul>
  );
}

/** What one stage row says after its name: the warning, else its size and first neutral status. */
function stageCaption(item: SetupItem, problemKinds: ProblemKinds, t: TranslateFn): string {
  const warning = warningOf(item, problemKinds, t);
  if (warning) return warning.text;
  const parts: string[] = [];
  if (item.bytes !== null) parts.push(formatBytes(item.bytes));
  else if (item.declaration && item.repositoryWide) parts.push(item.declaration);
  const neutral = neutralStatus(item, t).filter((text) => text !== t('hookWired'));
  if (neutral[0]) parts.push(neutral[0]);
  return parts.join(' · ');
}

/**
 * One category's items as they stand under their stage when the window is wide: a mark, the name and
 * one short caption per row, each selectable on its own.
 */
export function HarnessStageItemRows({ labelledBy, options, selectedKey, problemKinds, showTools, showMarks, onSelect, t }: ListProps) {
  return (
    <ul role="listbox" aria-labelledby={labelledBy} className="flex flex-col gap-0.5">
      {options.map((option) => {
        const { item, parent } = option;
        const selected = item.key === selectedKey;
        const caption = stageCaption(item, problemKinds, t);
        return (
          <li role="none" key={item.key}>
            <RowButton
              role="option"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              data-option-key={item.key}
              data-harness-item={item.key}
              data-harness-problem-item={problemKinds.has(item.key) || undefined}
              active={selected}
              hoverSurface="lift"
              size="sm"
              onClick={() => onSelect(item.key)}
              className={cn('grid w-full grid-cols-[0.875rem_minmax(0,1fr)_auto] items-center gap-2.5', parent && 'pl-7')}
            >
              <HarnessFileMark kind={fileMarkKind(item, problemKinds)} strong={selected} />
              <MiddleTruncated
                label={optionLabel(option)}
                className={cn('text-label', selected ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}
              />
              <span className="flex min-w-0 max-w-56 items-center gap-1.5 whitespace-nowrap text-label text-[color:var(--color-text-quaternary)]">
                {showTools && !parent && item.events ? <HarnessToolGlyphs tools={item.tools} showMarks={showMarks} /> : null}
                {caption ? <span className="truncate">{caption}</span> : null}
              </span>
            </RowButton>
          </li>
        );
      })}
    </ul>
  );
}

/** The section table's columns: mark, file, the tools that read it, size or warning. */
export const TABLE_COLUMNS = 'grid grid-cols-[0.875rem_minmax(0,1fr)_minmax(0,9rem)_5.5rem] items-center gap-x-3';

/**
 * One group of a section's table: a row per item with its mark, name and neutral statuses, the tools
 * that read it and its size, or the warning in the size's place. One line a row, so a long table
 * keeps its rhythm.
 */
export function HarnessTableRows({ labelledBy, options, selectedKey, problemKinds, showTools, showMarks, onSelect, t }: ListProps) {
  return (
    <ul role="listbox" aria-labelledby={labelledBy} className="flex flex-col">
      {options.map((option) => {
        const { item, parent } = option;
        const selected = item.key === selectedKey;
        const note = [...(item.events ? [item.events] : []), ...neutralStatus(item, t).filter((text) => text !== t('hookWired'))];
        const warning = warningOf(item, problemKinds, t);
        return (
          <li role="none" key={item.key} className="border-b border-[color:var(--color-divider)]">
            <RowButton
              role="option"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              data-option-key={item.key}
              data-harness-item={item.key}
              data-harness-problem-item={problemKinds.has(item.key) || undefined}
              active={selected}
              hoverSurface="lift"
              size="md"
              onClick={() => onSelect(item.key)}
              className={cn(TABLE_COLUMNS, 'min-h-10 w-full py-2', parent && 'pl-7')}
            >
              <HarnessFileMark kind={fileMarkKind(item, problemKinds)} strong={selected} />
              <span className="flex min-w-0 items-baseline gap-2">
                <MiddleTruncated
                  label={optionLabel(option)}
                  className={cn('shrink-0 max-w-full text-body', selected ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}
                />
                {note.length > 0 ? <span className="min-w-0 truncate text-label text-[color:var(--color-text-quaternary)]">{note.join(' · ')}</span> : null}
              </span>
              <span className="flex min-w-0 items-center overflow-hidden">
                {showTools && !parent ? <HarnessToolGlyphs tools={item.tools} showMarks={showMarks} /> : null}
              </span>
              <span className="flex justify-end">
                {warning ? <WarningBadge warning={warning} /> : null}
                {!warning && item.bytes !== null ? <span className={cn(COUNT, 'font-mono')}>{formatBytes(item.bytes)}</span> : null}
              </span>
            </RowButton>
          </li>
        );
      })}
    </ul>
  );
}
