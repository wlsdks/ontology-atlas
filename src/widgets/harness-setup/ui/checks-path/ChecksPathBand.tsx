import { Cloud, Laptop } from 'lucide-react';
import { useRef, useState, type KeyboardEvent } from 'react';

import { MOTION } from '@/shared/motion';
import { useSlidingIndicator } from '@/shared/motion/use-sliding-indicator';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { PathStage, PathStageId } from '../../model/checks-path/checks-path-types';
import { PATH_MARKS, PATH_STAGES } from '../../model/checks-path/path-definition';
import { HarnessMark } from './HarnessMark';
import { litTrail } from './lit-trail';

type Say = (key: string, values?: Record<string, string | number>) => string;

export const STAGE_PANEL_ID = 'checks-stage-panel';
export const stageTabId = (id: PathStageId) => `checks-stage-${id}`;

const CI_ONLY_SHAPE = PATH_MARKS.find((mark) => mark.id === 'ciOnly')!.shape;
const TRAVEL_MS = MOTION.base.duration * 1000;
/** The trail's front ends with the box, not one wire's fill after it: each wire takes `--motion-fast` to fill. */
const TRAIL_TRAVEL_MS = TRAVEL_MS - MOTION.fast.duration * 1000;

/** The stage index the trail last drew, so a move lights or darkens the wires between. */
function usePreviousIndex(index: number): number | null {
  const [state, setState] = useState<{ current: number; previous: number | null }>({ current: index, previous: null });
  if (state.current !== index) setState({ current: index, previous: state.current });
  return state.current === index ? state.previous : state.current;
}

/** Where each dot sits in its column, and the gap a wire keeps from it, in px. */
const DOT_INSET_PX = 16;
const DOT_SIZE_PX = 10;
const WIRE_GAP_PX = 6;

/**
 * One wire from a stage's dot to the next one's, its own grid item in the rail row from the first
 * stage's column to the start of the next stage's, so the crossing wire spans the boundary whole.
 */
function Wire({ lit, delayMs, fromColumn, toColumn }: { lit: boolean; delayMs: number; fromColumn: number; toColumn: number }) {
  return (
    <span
      aria-hidden
      data-checks-wire
      className="pointer-events-none relative row-start-2 h-px self-center bg-[color:var(--color-border-strong)]"
      style={{
        gridColumn: `${fromColumn} / ${toColumn}`,
        marginLeft: DOT_INSET_PX + DOT_SIZE_PX + WIRE_GAP_PX,
        marginRight: -(DOT_INSET_PX - WIRE_GAP_PX),
      }}
    >
      <span
        data-checks-trail={lit ? 'lit' : 'dark'}
        className="motion-work-fill absolute inset-x-0 -top-[0.5px] h-0.5 bg-[color:var(--color-text-tertiary)] [transition-duration:var(--motion-fast)]"
        style={{ transform: `scaleX(${lit ? 1 : 0})`, opacity: lit ? 1 : 0, transitionDelay: `${delayMs}ms` }}
      />
    </span>
  );
}

/**
 * The five stages a change passes, this computer's on the left of a dashed boundary and CI's on the
 * right, each with its name and count. The selected stage wears one sliding surface; the trail up
 * to it is lit. A tab set: arrows, Home and End move the selection along the path.
 */
export function ChecksPathBand({ stages, missedCount, selected, onSelect, say }: { stages: readonly PathStage[]; /** Kinds of problem the checks missed, named on After merge; 0 names none. */ missedCount: number; selected: PathStageId; onSelect: (id: PathStageId) => void; say: Say }) {
  const selectedIndex = Math.max(0, stages.findIndex((stage) => stage.id === selected));
  const previous = usePreviousIndex(selectedIndex);
  const reduced = usePrefersReducedMotion();
  const trail = litTrail(stages.length - 1, reduced ? null : previous, selectedIndex, TRAIL_TRAVEL_MS);
  const { containerRef, itemRef, indicatorStyle, placed, animated } = useSlidingIndicator(selected, 'surface-x');
  const tabs = useRef(new Map<PathStageId, HTMLButtonElement>());
  const localCount = PATH_STAGES.filter((stage) => stage.zone === 'local').length;

  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = stages.length - 1;
    const next =
      event.key === 'ArrowRight' ? Math.min(index + 1, last)
      : event.key === 'ArrowLeft' ? Math.max(index - 1, 0)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : null;
    if (next === null) return;
    event.preventDefault();
    const id = stages[next]!.id;
    onSelect(id);
    tabs.current.get(id)?.focus();
  };

  const columnOf = (index: number) => (index < localCount ? index + 1 : index + 2);

  return (
    <div
      data-testid="checks-path-band"
      className="@container/band overflow-hidden rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]"
    >
      <div
        ref={containerRef}
        role="tablist"
        aria-label={say('checks.path.aria')}
        className="relative grid grid-cols-[repeat(3,minmax(0,1fr))_1.75rem_repeat(2,minmax(0,1fr))] grid-rows-[1.75rem_1.25rem_auto] pb-2"
      >
        <div aria-hidden className="col-start-4 col-end-7 row-start-1 row-end-4 -mb-2 bg-[linear-gradient(to_right,transparent_0.875rem,var(--color-overlay-recessed)_0.875rem)]" />
        <div aria-hidden className="col-start-4 row-start-1 row-end-4 -mb-2 mx-auto w-0 border-l border-dashed border-[color:var(--color-border-strong)]" />
        <div className="col-start-1 col-end-4 row-start-1 flex items-center gap-2 px-4 text-label font-[var(--font-weight-signature)] text-[color:var(--color-text-tertiary)]">
          <Laptop size={ICON_SIZE.md} aria-hidden className="shrink-0" />
          <span className="truncate">{say('checks.path.local')}</span>
        </div>
        <div className="col-start-5 col-end-7 row-start-1 flex items-center gap-2 px-4 text-label font-[var(--font-weight-signature)] text-[color:var(--color-text-tertiary)]">
          <Cloud size={ICON_SIZE.md} aria-hidden className="shrink-0" />
          <span className="truncate">{say('checks.path.ci')}</span>
        </div>
        {trail.map((segment, index) => (
          <Wire key={index} lit={segment.lit} delayMs={segment.delayMs} fromColumn={columnOf(index)} toColumn={columnOf(index + 1)} />
        ))}
        {placed ? (
          <span
            aria-hidden
            data-selection-indicator="surface-x"
            data-animated={animated ? 'true' : 'false'}
            className="motion-indicator rounded-card bg-[color:var(--chrome-active-surface)] shadow-[inset_0_0_0_1px_var(--chrome-active-border)]"
            style={indicatorStyle}
          />
        ) : null}
        {stages.map((stage, index) => {
          const active = index === selectedIndex;
          const definition = PATH_STAGES.find((entry) => entry.id === stage.id)!;
          return (
            <button
              key={stage.id}
              ref={(element) => {
                if (element) tabs.current.set(stage.id, element);
              }}
              type="button"
              // eslint-disable-next-line no-restricted-syntax -- a stage carries a node on the rail, a count and a second line, which TabBar's label cannot hold; arrows, Home and End are handled in this band
              role="tab"
              id={stageTabId(stage.id)}
              aria-selected={active}
              aria-controls={STAGE_PANEL_ID}
              tabIndex={active ? 0 : -1}
              data-checks-stage={stage.id}
              data-empty={stage.empty || undefined}
              onClick={() => onSelect(stage.id)}
              onKeyDown={(event) => move(event, index)}
              style={{ gridColumnStart: columnOf(index) }}
              className="relative row-start-2 row-end-4 flex min-w-0 flex-col rounded-card text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
            >
              <span className="flex h-5 shrink-0 items-center" style={{ paddingLeft: DOT_INSET_PX }}>
                <span
                  aria-hidden
                  data-checks-dot
                  className={cn(
                    'size-2.5 shrink-0 rounded-full transition-[transform,background-color] ease-[var(--motion-ease)]',
                    stage.empty
                      ? 'size-1.5 bg-[color:var(--color-text-quaternary)]'
                      : active
                        ? 'scale-125 bg-[color:var(--color-text-primary)] ring-[3px] ring-[color:var(--color-indigo-a16)]'
                        : index < selectedIndex
                          ? 'bg-[color:var(--color-text-secondary)]'
                          : 'bg-[color:var(--color-text-tertiary)]',
                  )}
                />
              </span>
              <span
                ref={itemRef(stage.id)}
                data-checks-stage-label
                className={cn(
                  // Five stages in a narrow band leave each about ten characters, so the right padding and the size give way first.
                  'mx-1 flex min-w-0 flex-1 flex-col gap-0.5 rounded-card px-3 py-1.5 @max-[36rem]/band:pr-0.5',
                  !placed && active && 'bg-[color:var(--chrome-active-surface)] shadow-[inset_0_0_0_1px_var(--chrome-active-border)]',
                )}
              >
                <span
                  className={cn(
                    'min-w-0 break-keep font-[var(--font-weight-emphasis)] [overflow-wrap:anywhere] @max-[36rem]/band:text-body',
                    active ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]',
                  )}
                >
                  {say(definition.nameKey)}
                </span>
                {/* Only in CI follows the count while both fit, else takes its own line; neither is cut. */}
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-label">
                  <span className={cn('min-w-0 break-keep', active ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]')}>
                    {say(definition.countKey, { count: stage.count })}
                  </span>
                  {stage.onlyCiCount !== null && stage.onlyCiCount > 0 ? (
                    <span data-checks-only-ci className="flex min-w-0 items-center gap-1.5 break-keep text-[color:var(--color-text-secondary)]">
                      <HarnessMark shape={CI_ONLY_SHAPE} />
                      <span>{say('checks.path.onlyCi', { count: stage.onlyCiCount })}</span>
                    </span>
                  ) : null}
                  {stage.id === 'merged' && missedCount > 0 ? (
                    <span data-checks-missed-count className="min-w-0 break-keep text-[color:var(--color-text-secondary)]">
                      {say('checks.missed.today.band', { count: missedCount })}
                    </span>
                  ) : null}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
