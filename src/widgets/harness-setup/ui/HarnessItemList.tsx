import type { KeyboardEvent } from 'react';

import { cn } from '@/shared/lib/cn';
import { RowButton } from '@/shared/ui';
import { badgeClass } from '@/shared/ui/badge-class';

import { fileMarkKind, type ProblemKinds } from '../lib/file-marks';
import { eventMoments, type MomentWords } from '../lib/hook-sentence';
import { groupTally, type SetupGroupId, type SetupItem, type SetupProblem, type SetupSectionId } from '../model/harness-setup';
import { HarnessFileMark } from './HarnessFileMarks';
import { HarnessToolGlyphs } from './HarnessToolGlyphs';
import { formatBytes, shortLabel } from './harness-setup-format';
import { statusTags, tagText, WARNING_BADGE, type TranslateFn } from './harness-setup-item';

const COUNT = 'shrink-0 text-label tabular-nums text-[color:var(--color-text-tertiary)]';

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
  const head = label.slice(0, label.length - tail.length);
  /* An empty first part would give the row its baseline at its bottom edge, so a name in a root folder has none. */
  return (
    <span title={label} className={cn('flex min-w-0 items-baseline font-mono', className)}>
      {head ? <span className="min-w-0 shrink-[1000] truncate">{head}</span> : null}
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

const PERMISSION_TAGS: ReadonlySet<string> = new Set(['deny', 'ask', 'allow']);

/**
 * The neutral statuses a row names in words after its event and tools; the warning stands as a
 * badge. `allPermissions` names all three permission lists, zeros too, where no summary above does.
 */
function neutralStatus(item: SetupItem, t: TranslateFn, allPermissions: boolean): string[] {
  const full = allPermissions && item.permissionCounts;
  const words = statusTags(item)
    .filter((tag) => !tag.warning && !(full && PERMISSION_TAGS.has(tag.key)))
    .map((tag) => tagText(tag, item, t).text);
  if (!full) return words;
  return [
    ...words,
    t('permissionDeny', { count: full.deny }),
    t('permissionAsk', { count: full.ask }),
    t('permissionAllow', { count: full.allow }),
  ];
}

/** The row's one warning: the problem the model found, else a warning status of the item. */
function warningOf(item: SetupItem, problemKinds: ProblemKinds, t: TranslateFn): { key: string; text: string } | null {
  if (problemKinds.get(item.key) === 'codex-cap') return { key: 'cap', text: t('capOver') };
  const warning = statusTags(item).find((tag) => tag.warning);
  return warning ? { key: warning.key, text: tagText(warning, item, t).text } : null;
}

export function WarningBadge({ warning }: { warning: { key: string; text: string } }) {
  return (
    <span data-harness-status={warning.key} className={badgeClass({ shape: 'tag', className: cn('shrink-0 whitespace-nowrap', WARNING_BADGE) })}>
      {warning.text}
    </span>
  );
}

interface ListProps {
  id?: string;
  labelledBy: string;
  options: readonly ItemOption[];
  selectedKey: string | null;
  problemKinds: ProblemKinds;
  /** Draws each row's readers; false leaves the cell empty, as when the section line names them once. */
  showTools: boolean;
  showMarks: boolean;
  /** Each permission-rule row names deny, ask and allow, zeros too. */
  allPermissions?: boolean;
  /** `TABLE_COLUMNS` under Context's column names; elsewhere `LIST_COLUMNS`, readers at the right edge. */
  columns?: string;
  onSelect: (key: string) => void;
  t: TranslateFn;
}

/** The section table's columns: file, the tools that read it, size or warning. */
export const TABLE_COLUMNS = 'grid grid-cols-[minmax(0,1fr)_minmax(0,9rem)_5.5rem] items-center gap-x-3';

/** The same cells with no column names above them: the readers and a warning close to the right edge. */
export const LIST_COLUMNS = 'grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3';

/**
 * One group of a section's table: a row per item with its name, the mark of a state it carries, its
 * neutral statuses, the tools that read it and its size, or the warning in the size's place. One
 * line a row, so a long table keeps its rhythm; every name starts on the same edge.
 */
export function HarnessTableRows({
  id,
  labelledBy,
  options,
  selectedKey,
  problemKinds,
  showTools,
  showMarks,
  allPermissions = false,
  columns = TABLE_COLUMNS,
  onSelect,
  t,
}: ListProps) {
  return (
    <ul id={id} role="listbox" aria-labelledby={labelledBy} className="flex flex-col">
      {options.map((option) => {
        const { item, parent } = option;
        const selected = item.key === selectedKey;
        const note = [...(item.events ? [eventMoments(item.events, t as unknown as MomentWords)] : []), ...neutralStatus(item, t, allPermissions).filter((text) => text !== t('hookWired'))];
        const warning = warningOf(item, problemKinds, t);
        const mark = fileMarkKind(item, problemKinds);
        return (
          <li role="none" key={item.key} className="border-b border-[color:var(--color-border-soft)]">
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
              className={cn(columns, 'w-full')}
            >
              {/* The note drops under the name before the name is cut. */}
              <span className={cn('flex min-w-0 flex-wrap items-baseline gap-x-2', parent && 'pl-5')}>
                <MiddleTruncated
                  label={optionLabel(option)}
                  className={cn('min-w-0 max-w-full text-body', selected ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}
                />
                {/* Only a mark that carries a state is drawn; a plain file's would be the same dot on every row. */}
                {mark === 'filled' ? null : <span className="self-center"><HarnessFileMark kind={mark} strong={selected} /></span>}
                {note.length > 0 ? <span className="min-w-0 break-keep text-label text-[color:var(--color-text-tertiary)]">{note.join(' · ')}</span> : null}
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
