import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion';
import { FeatureStagePulse } from '@/shared/ui';
import { AtlasSymbol } from '@/shared/ui/marks/brand-mark';
import { VendorMark } from '@/shared/ui/marks/service-marks/vendor-mark';

export interface ReachingAgent {
  id: string;
  icon: string | null;
  ink: string | null;
}

/** Four marks fit the column beside the folder; a fifth agent is still a row in the list below. */
const MAX_DRAWN = 4;
const TILE_PX = 48;
const GAP_PX = 16;
const LINE_START_PX = TILE_PX + 8;
const FOLDER_LEFT_PX = 264;
const FOLDER_TILE_PX = 64;
const WIDTH_PX = FOLDER_LEFT_PX + FOLDER_TILE_PX;
const PULSE_STAGGER_S = 0.18;

/** The path from an agent's mark at `fromY` to the folder's at `toY`: level at both ends. */
export function reachPath(fromY: number, toY: number): string {
  const endX = FOLDER_LEFT_PX - 8;
  const bendX = (LINE_START_PX + endX) / 2;
  return `M ${LINE_START_PX} ${fromY} C ${bendX} ${fromY} ${bendX} ${toY} ${endX} ${toY}`;
}

/**
 * The agents this computer can run, each joined to the open folder's map: a chat opened from
 * here starts that agent with Atlas's tools on this folder. A light runs each line once on
 * arrival and again while the pointer is over the picture; under reduced motion only lines.
 */
export function AgentsReachFolder({ agents, folderName }: { agents: readonly ReachingAgent[]; folderName: string | null }) {
  const reduced = usePrefersReducedMotion();
  const [arriving, setArriving] = useState(true);
  const [engaged, setEngaged] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setArriving(false), MOTION.choreography.duration * 1000);
    return () => window.clearTimeout(timer);
  }, []);

  const drawn = agents.slice(0, MAX_DRAWN);
  const columnPx = drawn.length * TILE_PX + (drawn.length - 1) * GAP_PX;
  const heightPx = Math.max(columnPx, FOLDER_TILE_PX + 24);
  const columnTopPx = (heightPx - columnPx) / 2;
  const folderCentreY = heightPx / 2;
  const centreOf = (index: number) => columnTopPx + index * (TILE_PX + GAP_PX) + TILE_PX / 2;

  return (
    <div
      aria-hidden
      data-testid="agents-reach-folder"
      data-agent-count={drawn.length}
      className="relative mx-auto my-4 w-fit"
      onPointerEnter={() => setEngaged(true)}
      onPointerLeave={() => setEngaged(false)}
    >
      <div className="pointer-events-none absolute -inset-x-24 -inset-y-10 bg-[radial-gradient(var(--color-overlay-3)_1px,transparent_1px)] [background-size:16px_16px] [mask-image:radial-gradient(closest-side,black,transparent)]" />
      <motion.div
        className="pointer-events-none absolute -inset-x-12 -inset-y-6 bg-[radial-gradient(closest-side,var(--color-indigo-a24),transparent)]"
        initial={reduced ? false : { opacity: 0 }}
        animate={{ opacity: engaged ? 1 : 0.55 }}
        transition={reduced ? MOTION.fast : arriving ? MOTION.choreography : MOTION.slow}
      />
      <div className="relative" style={{ width: WIDTH_PX, height: heightPx }}>
        <svg className="absolute inset-0 overflow-visible" width={WIDTH_PX} height={heightPx} viewBox={`0 0 ${WIDTH_PX} ${heightPx}`}>
          {drawn.map((agent, index) => {
            const d = reachPath(centreOf(index), folderCentreY);
            return (
              <g key={agent.id}>
                <path d={d} fill="none" stroke="var(--color-border-strong)" strokeWidth="1.5" strokeLinecap="round" />
                <FeatureStagePulse d={d} delay={0.3 + index * PULSE_STAGGER_S} engaged={engaged} reduced={reduced} />
              </g>
            );
          })}
        </svg>
        {drawn.map((agent, index) => (
          <motion.span
            key={agent.id}
            data-reach-agent={agent.id}
            className="absolute left-0 [&_[data-vendor-mark]]:size-12 [&_[data-vendor-mark-ink]]:size-7"
            style={{ top: centreOf(index) - TILE_PX / 2 }}
            initial={reduced ? false : { opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={reduced ? MOTION.fast : { ...MOTION.expressive, delay: index * PULSE_STAGGER_S }}
          >
            <VendorMark src={agent.icon} ink={agent.ink} />
          </motion.span>
        ))}
        <motion.span
          className="absolute flex flex-col items-center gap-2"
          style={{ left: FOLDER_LEFT_PX, top: folderCentreY - FOLDER_TILE_PX / 2, width: FOLDER_TILE_PX }}
          initial={reduced ? false : { opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={reduced ? MOTION.fast : MOTION.expressive}
        >
          <AtlasSymbol size={FOLDER_TILE_PX} alt="" className="rounded-card" />
          {folderName ? (
            <span className="max-w-40 truncate text-label leading-label text-[color:var(--color-text-tertiary)]" data-testid="agents-reach-folder-name">
              {folderName}
            </span>
          ) : null}
        </motion.span>
      </div>
    </div>
  );
}
