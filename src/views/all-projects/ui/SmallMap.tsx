import { cn } from '@/shared/lib/cn';

import type { SmallMapState } from '../model/use-small-maps';

const LINE = 'fill-none [vector-effect:non-scaling-stroke]';
/** A ring in the middle: a project whose map is not there, or not here to draw. */
const RING_RADIUS = 260;

/** One project's map, or the ring that stands for it. The words beside it say what it is, so it is not read out. */
export function SmallMap({ map, size, waits, className }: { map: SmallMapState; size: number; waits: boolean; className?: string }) {
  const ink = waits ? 'text-[color:var(--color-status-warning)]' : 'text-[color:var(--map-node-stroke-project)]';
  return (
    <svg aria-hidden viewBox="-1000 -1000 2000 2000" width={size} height={size} data-small-map={map.kind} className={cn('shrink-0 overflow-visible', className)}>
      {map.kind === 'drawn' ? (
        <g className="settings-section-in">
          <path d={map.paths.holds} className={cn(LINE, 'stroke-[color:var(--map-node-stroke-dim)]')} strokeWidth={1} />
          <path d={map.paths.needs} className={cn(LINE, 'stroke-[color:var(--map-node-stroke-dim)]')} strokeWidth={1} strokeOpacity={0.55} />
          <path d={map.paths.dots} className="fill-[color:var(--map-node-stroke-dim)]" />
          <path d={map.paths.discs} className="fill-[color:var(--color-map-ground)] stroke-[color:var(--map-node-stroke-domain)] [vector-effect:non-scaling-stroke]" strokeWidth={1.5} />
          <path d={map.paths.cores} className="fill-[color:var(--map-node-stroke-domain)]" />
          <g className={ink}>
            <path d={map.paths.hub} className="fill-[color:var(--color-map-ground)] stroke-current [vector-effect:non-scaling-stroke]" strokeWidth={1.5} />
            <path d={map.paths.hubCore} className="fill-current" />
          </g>
        </g>
      ) : (
        <circle
          r={RING_RADIUS}
          strokeWidth={1.5}
          strokeDasharray={map.kind === 'reading' ? '3 5' : undefined}
          className={cn(LINE, 'stroke-current', waits ? ink : 'text-[color:var(--map-node-stroke-dim)]')}
        />
      )}
    </svg>
  );
}
