import { memo } from 'react';

import { cn } from '@/shared/lib/cn';

import type { PlacedLine } from '../../../model/relations/picture/layout';

export const ARROW = 'M-5 -5L4.5 0L-5 5z';
export const BITE_PX = 6;

/** The lines from later tickets into the earlier ones near them whose code they changed. Their tickets say the same in words, and take the presses. */
export const RewriteLines = memo(function RewriteLines({ lines, width, height, pressed, isDim }: { lines: readonly PlacedLine[]; width: number; height: number; pressed: string | null; isDim: boolean }) {
  return (
    <svg aria-hidden data-testid="tickets-rewrites" width={width} height={height} className="pointer-events-none absolute left-0 top-0 overflow-visible">
      {lines.map(({ join, path, arrow, bite }) => {
        const isLit = join.later.number === pressed || join.earlier.number === pressed;
        return (
          <g key={`${join.later.number} ${join.earlier.number}`} data-rewrite={`${join.later.number} ${join.earlier.number}`} className={cn('transition-opacity', isDim && !isLit && 'opacity-15')}>
            <g className="group-data-arriving/picture:animate-[panelCrossfadeIn_var(--motion-settle)_var(--motion-ease)_var(--motion-slow)_both]">
              <path className="fill-none stroke-[var(--color-canvas)] [stroke-width:7.5]" d={path} />
              <circle className="fill-[var(--color-canvas)]" cx={bite[0]} cy={bite[1]} r={BITE_PX} />
              <path className="fill-none stroke-[var(--color-indigo-accent)] [stroke-width:2.5]" d={path} />
              <path className="fill-[var(--color-indigo-accent)]" d={ARROW} transform={`translate(${arrow.x} ${arrow.y}) rotate(${arrow.turn})`} />
            </g>
          </g>
        );
      })}
    </svg>
  );
});
