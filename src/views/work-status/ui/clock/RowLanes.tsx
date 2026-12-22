import { memo, useId } from 'react';

import {
  clockX,
  laneMarksOf,
  silhouetteOf,
  silhouettePath,
  type LaneInput,
  type LaneMark,
} from '@/shared/lib/work-status/signals/clock-lanes';
import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';

import type { RunFigure } from './run-figure';
import { strandOf, waitStartOf, type RowGeometry } from './row-geometry';

/** A fold marks a step as recent for two minutes after it ended. */
const FOLD_RECENT_MS = 120_000;
/** Trail marks step from just ended to fifteen minutes old in seven values, so near marks never shimmer. */
const TRAIL_STEPS = 7;
const BRANCH_RADIUS = 6;

function trailFill(mark: LaneMark): string {
  if (mark.failed) return 'var(--workshop-act)';
  const newer = Math.round((1 - mark.age) * TRAIL_STEPS) / TRAIL_STEPS;
  return `color-mix(in srgb, var(--work-run-trail-new) ${Math.round(newer * 100)}%, var(--work-run-trail-old))`;
}

/** The life line, entering through a fade when it began before the clock. */
function LifeLine({ x0, x1, y, fill, fadeId, fades }: { x0: number; x1: number; y: number; fill: string; fadeId: string; fades: boolean }) {
  if (x1 <= x0) return null;
  return <rect x={x0} y={y - 0.5} width={x1 - x0} height={1} fill={fades ? `url(#${fadeId})` : fill} />;
}

/** One lane: its life line, its finished marks, and the spell running now. */
function Lane({ lane, testLane, y, nowMs, width, markHeight, lead, fadeId }: {
  lane: LaneInput;
  testLane: string;
  y: number;
  nowMs: number;
  width: number;
  markHeight: number;
  lead: boolean;
  fadeId: string;
}) {
  const { life, marks, live } = laneMarksOf(lane, nowMs, width);
  return (
    <g data-testid="running-lane" data-lane={testLane}>
      {life ? <LifeLine x0={life.x0} x1={life.x1} y={y} fill={lead ? 'var(--work-run-life-lead)' : 'var(--work-run-life)'} fadeId={fadeId} fades={life.entersFromLeft} /> : null}
      {marks.map((mark, index) => (
        <rect
          key={index}
          data-testid="running-mark"
          data-at-ms={mark.atMs}
          x={mark.x0}
          width={mark.x1 - mark.x0}
          y={y - markHeight / 2}
          height={markHeight}
          fill={trailFill(mark)}
        />
      ))}
      {live ? (
        <rect data-testid="running-mark" data-at-ms={live.atMs} data-live="" x={live.x0} width={Math.max(2, live.x1 - live.x0)} y={y - markHeight / 2}
          height={markHeight} fill="var(--work-run-live)" />
      ) : null}
    </g>
  );
}

/** The branch from the lead's lane down to a subagent's, where the subagent began. */
function Branch({ atMs, fromY, toY, nowMs, width }: { atMs: number | null; fromY: number; toY: number; nowMs: number; width: number }) {
  if (atMs === null || nowMs - atMs >= 900_000 || atMs > nowMs) return null;
  const x = clockX(atMs, nowMs, width);
  const radius = Math.min(BRANCH_RADIUS, Math.abs(toY - fromY));
  return <path d={`M${x},${fromY} V${toY - radius} Q${x},${toY} ${x + radius},${toY}`} fill="none" stroke="var(--work-run-life)" strokeWidth={1} />;
}

/** The fold: every folded subagent's marks as one line, so many never add up to a brighter block. */
function FoldLane({ lane, y, nowMs, width, markHeight }: { lane: LaneInput; y: number; nowMs: number; width: number; markHeight: number }) {
  const { marks, live } = laneMarksOf(lane, nowMs, width);
  const first = lane.steps.reduce<number | null>((min, step) => (min === null || step.startedAtMs < min ? step.startedAtMs : min), null);
  const lifeX = first === null ? null : clockX(first, nowMs, width);
  return (
    <g data-testid="running-lane" data-lane="fold">
      {lifeX !== null ? <rect x={lifeX} y={y - 0.5} width={Math.max(0, width - lifeX)} height={1} fill="var(--work-run-life)" /> : null}
      {marks.map((mark, index) => (
        <rect
          key={index}
          data-testid="running-mark"
          data-at-ms={mark.atMs}
          x={mark.x0}
          width={mark.x1 - mark.x0}
          y={y - markHeight / 2}
          height={markHeight}
          fill={nowMs - mark.atMs < FOLD_RECENT_MS ? 'var(--work-run-fold-recent)' : 'var(--work-run-fold-old)'}
        />
      ))}
      {live ? <rect data-testid="running-mark" data-at-ms={live.atMs} data-live="" x={live.x0} y={y - 1} width={Math.max(2, live.x1 - live.x0)} height={2} fill="var(--work-run-fold-live)" /> : null}
    </g>
  );
}

/**
 * One row's lanes on the shared clock, as SVG: the silhouette of how many of its hands worked
 * under everything, the lead's lane with its wait as an amber bar, a lane for each subagent line
 * with its branch, and the fold. Drawn once per read, with no motion in between; marks carry
 * their time so a check can measure that a time sits at one x in every lane. A time is no mark's
 * identity: a hand can start two steps at once and the fold joins many hands' steps, so each mark
 * is keyed by its place in the read.
 */
export const RowLanes = memo(function RowLanes({ agent, geometry, nowMs, figure }: { agent: RunningAgent; geometry: RowGeometry; nowMs: number; figure: RunFigure }) {
  const fadeId = useId();
  const { width } = figure;
  if (width <= 0) return null;
  const columns = silhouetteOf(agent.hands, nowMs, width, geometry.silhouetteHeight);
  const lead = geometry.leadStrandY;
  const waitFrom = waitStartOf(agent);
  const waitX = waitFrom === null ? null : clockX(waitFrom, nowMs, width);
  const extra = geometry.extraTops;
  return (
    <svg aria-hidden width={width} height={geometry.height} className="pointer-events-none absolute top-0 left-4 overflow-visible">
      <defs>
        <linearGradient id={fadeId} x1="0" x2={figure.fade} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--work-run-life)" stopOpacity={0} />
          <stop offset="1" stopColor="var(--work-run-life-lead)" />
        </linearGradient>
      </defs>
      {columns.length > 0 ? <path d={silhouettePath(columns, width, geometry.silhouetteBaseY)} fill="var(--work-run-silhouette)" /> : null}
      <Lane lane={agent.lane} testLane="lead" y={lead} nowMs={nowMs} width={width} markHeight={figure.mark} lead fadeId={fadeId} />
      {waitX !== null ? (
        <rect x={waitX} y={lead - figure.waitBar / 2} width={Math.max(2, width - waitX)} height={figure.waitBar} fill="var(--color-status-warning)" />
      ) : null}
      {agent.subagents.map((subagent, index) => {
        const top = extra[index];
        if (top === undefined) return null;
        const y = strandOf(top);
        return (
          <g key={subagent.number}>
            <Branch atMs={subagent.lane.startedAtMs} fromY={lead} toY={y} nowMs={nowMs} width={width} />
            <Lane lane={subagent.lane} testLane={`sub-${subagent.number}`} y={y} nowMs={nowMs} width={width} markHeight={figure.laneMark} lead={false} fadeId={fadeId} />
          </g>
        );
      })}
      {agent.fold && !agent.fold.open && extra[agent.subagents.length] !== undefined ? (
        <FoldLane lane={agent.fold.lane} y={strandOf(extra[agent.subagents.length]!)} nowMs={nowMs} width={width} markHeight={figure.laneMark} />
      ) : null}
    </svg>
  );
});
