import { useEffect, useId, type ComponentProps, type KeyboardEvent } from 'react';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';

import { cn } from '@/shared/lib/cn';
import { firstPress } from '@/shared/lib/first-press';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { useScrollEdgeFade } from '@/shared/lib/use-scroll-edge-fade';

import { controlClass } from '../control-class';
import { SegmentedControl } from '../fields/segmented-control';
import { MakerMark } from '../marks/service-marks/vendor-mark';
import { menuRow, menuRule, menuSurface } from '../surfaces/menu-surface';
import { Surface } from '../surfaces/surface';
import { ICON_SIZE } from '../tokens/icon-size';

export interface AnswererRow<Pick> {
  key: string;
  name: string;
  /** What is said beside the name: that it answers where none is named, or how it is reached. */
  note?: string;
  pick: Pick;
}

export interface AnswererGroup<Pick> {
  key: string;
  name: string;
  /** The maker's mark, by its bundled address. */
  icon: string | null;
  /** What a pick here does beside it, or why there can be none now. */
  note?: string;
  /** Nothing here can be picked now, which `note` explains. */
  isHeld?: boolean;
  rows: readonly AnswererRow<Pick>[];
}

export interface AnswererEffort {
  /** Whose thinking it is about. */
  label: string;
  /** What a longer or shorter step means; `null` where there are none to choose. */
  hint: string | null;
  /** Said in place of the steps where the model has none, so that the sheet keeps its height. */
  none: string;
  steps: readonly { value: string; label: string }[];
  value: string;
  isHeld: boolean;
  onChoose: (step: string) => void;
}

interface AnswererPickerProps<Pick> {
  testId: string;
  label: string;
  /** What the closed picker shows: the agent, the model where one is named, and how long that thinks. */
  shown: { agent: string; model: string | null; effort: string | null };
  groups: readonly AnswererGroup<Pick>[];
  /** The key of the row that answers now. */
  value: string | null;
  /** Leaves the sheet open where it answers `true`, so that the thinking length can follow. */
  onPick: (pick: Pick) => boolean;
  effort: AnswererEffort | null;
  /** Where what the one that answers reads goes, for whoever hears the picker: the panel shows it over the box. */
  note: string;
  onOpen?: () => void;
}

const OPTION = '[role="option"]';

function moveBetweenOptions(event: KeyboardEvent<HTMLElement>): void {
  const options = [...event.currentTarget.querySelectorAll<HTMLElement>(OPTION)];
  const at = options.indexOf(document.activeElement as HTMLElement);
  const last = options.length - 1;
  const to = { ArrowDown: Math.min(at + 1, last), ArrowUp: Math.max(at - 1, 0), Home: 0, End: last }[event.key];
  if (to === undefined || at === -1) return;
  event.preventDefault();
  event.stopPropagation();
  options[to]?.focus();
}

/** Fades at its foot while more rows stand below; at its head each agent's name stays in place. */
function OptionList({ children, ...list }: Omit<ComponentProps<'div'>, 'role' | 'className' | 'style'>) {
  const { scrollRef, contentRef, measure, mask } = useScrollEdgeFade({ isTopHeld: true });
  return (
    <div
      {...list}
      ref={scrollRef}
      role="listbox"
      onScroll={measure}
      onKeyDown={moveBetweenOptions}
      style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
      className="atlas-scroll-quiet min-h-0 scroll-pt-8 overflow-y-auto overscroll-contain"
    >
      <div ref={contentRef}>{children}</div>
    </div>
  );
}

/**
 * Who answers, chosen beside Send: every agent with its models in one list, and how long the chosen model
 * thinks under it. The sheet stands over the message box, whose card it is placed by. A pick moves nothing in it.
 */
export function AnswererPicker<Pick>({ testId, label, shown, groups, value, onPick, effort, note, onOpen }: AnswererPickerProps<Pick>) {
  const { open, setOpen, ref } = useDismissibleMenu({ closeOnFocusAway: true });
  const id = useId();
  const rows = groups.flatMap((group) => group.rows);
  /** The one Tab comes to: the chosen one, or the first where nothing listed answers. */
  const reachable = rows.some(({ key }) => key === value) ? value : rows[0]?.key;
  useEffect(() => {
    if (!open) return;
    const chosen = ref.current?.querySelector<HTMLElement>(`${OPTION}[tabindex="0"]`);
    chosen?.focus({ preventScroll: true });
    chosen?.scrollIntoView?.({ block: 'nearest' });
  }, [open, ref]);
  const turn = (toOpen: boolean) => {
    if (toOpen) onOpen?.();
    setOpen(toOpen);
  };
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <div ref={ref} className="min-w-0">
      <button
        type="button"
        data-testid={testId}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-label={[label, shown.agent, shown.model, shown.effort].filter(Boolean).join(', ')}
        aria-describedby={`${id}-note`}
        onClick={firstPress(() => turn(!open))}
        onKeyDown={(event) => {
          if (open || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
          event.preventDefault();
          turn(true);
        }}
        className={controlClass({ shape: 'segment', size: 'lg', hoverInk: 'strong', hoverSurface: 'lift', className: cn('min-w-0 max-w-full gap-1.5 px-2 text-body leading-body', open && 'bg-[color:var(--color-overlay-3)]') })}
      >
        <span className={shown.model === null
          ? 'min-w-0 truncate font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]'
          : 'hidden shrink-0 @min-[368px]/composer:inline'}
        >
          {shown.agent}
        </span>
        {shown.model === null ? null : <span className="min-w-0 truncate font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{shown.model}</span>}
        {shown.effort === null ? null : <span className="hidden shrink-0 @min-[320px]/composer:inline">{shown.effort}</span>}
        <Chevron size={ICON_SIZE.sm} aria-hidden className="shrink-0" />
      </button>
      <span id={`${id}-note`} hidden>{note}</span>
      {/* The card of the message box is what this is placed by. */}
      <div className="pointer-events-none absolute -inset-x-px bottom-full z-20 mb-2">
        <Surface open={open} origin="bottom right" motion="overlay" className="pointer-events-auto" data-testid={`${testId}-sheet`}>
          {/* A press on the sheet's ground is no press on the card, which would write in its box. */}
          <div className={cn(menuSurface('raised'), 'flex max-h-[min(440px,calc(100dvh-15rem))] flex-col')} onMouseDown={(event) => event.stopPropagation()}>
            <OptionList id={`${id}-list`} aria-label={label}>
              {groups.map((group, index) => (
                <div key={group.key} role="group" aria-labelledby={`${id}-${group.key}`} data-answerer-group={group.key}>
                  {index === 0 ? null : <div aria-hidden className={menuRule('app')} />}
                  <div className="sticky top-0 z-10 flex h-8 items-center gap-2.5 bg-[color:var(--color-frame)] px-2.5">
                    <MakerMark src={group.icon} size="cell" />
                    <span id={`${id}-${group.key}`} className="shrink-0 text-body font-[var(--font-weight-emphasis)] leading-body text-[color:var(--color-text-primary)]">{group.name}</span>
                    {group.note ? <span id={`${id}-${group.key}-note`} title={group.note} className="min-w-0 truncate text-label leading-label text-[color:var(--color-text-secondary)]">{group.note}</span> : null}
                  </div>
                  {group.rows.map((row) => {
                    const isChosen = row.key === value;
                    return (
                      <button
                        key={row.key}
                        type="button"
                        role="option"
                        aria-selected={isChosen}
                        aria-disabled={group.isHeld && !isChosen ? true : undefined}
                        aria-describedby={group.note ? `${id}-${group.key}-note` : undefined}
                        tabIndex={row.key === reachable ? 0 : -1}
                        data-answerer={row.key}
                        onClick={() => {
                          if (isChosen || group.isHeld) return;
                          if (!onPick(row.pick)) setOpen(false);
                        }}
                        className={menuRow('app', {
                          active: isChosen,
                          className: cn('text-body text-[color:var(--color-text-secondary)]', isChosen && 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]', group.isHeld && !isChosen && 'cursor-default text-[color:var(--color-text-quaternary)] hover:bg-transparent hover:text-[color:var(--color-text-quaternary)]'),
                        })}
                      >
                        <span aria-hidden className="flex size-5 shrink-0 items-center justify-center">
                          {isChosen ? <Check size={ICON_SIZE.lg} /> : null}
                        </span>
                        <span title={row.name} className="min-w-0 truncate">{row.name}</span>
                        {row.note ? <span className="shrink-0 text-label font-normal leading-label text-[color:var(--color-text-tertiary)]">{row.note}</span> : null}
                      </button>
                    );
                  })}
                </div>
              ))}
            </OptionList>
            <div aria-hidden className={menuRule('app')} />
            {effort ? (
              <div className="flex shrink-0 flex-col gap-1.5 px-2.5 py-1.5">
                <div className="flex justify-between gap-3 text-label leading-label text-[color:var(--color-text-tertiary)]">
                  <span id={`${id}-effort`} className="min-w-0 truncate">{effort.label}</span>
                  {effort.hint ? <span className="hidden shrink-0 @min-[368px]/composer:inline">{effort.hint}</span> : null}
                </div>
                {effort.steps.length === 0 ? <p className="flex h-8 items-center text-body leading-body text-[color:var(--color-text-tertiary)]">{effort.none}</p> : <SegmentedControl
                  labelledBy={`${id}-effort`}
                  value={effort.value}
                  options={effort.steps}
                  onChange={effort.onChoose}
                  disabled={effort.isHeld}
                  fill
                  testId={`${testId}-effort`}
                  className="[&>button]:whitespace-nowrap [&>button]:px-1 @max-[420px]/composer:[&>button]:px-0 @max-[420px]/composer:[&>button]:text-label"
                />}
              </div>
            ) : null}
          </div>
        </Surface>
      </div>
    </div>
  );
}
