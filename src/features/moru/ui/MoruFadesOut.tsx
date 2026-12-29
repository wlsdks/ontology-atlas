import { MORU_BODY } from '../model/body';
import { HELD_CELL } from '../model/figure-clips';
import type { MoruSpot } from '../model/standing-spot';
import { MoruFace } from './MoruFace';
import { MoruSprite } from './MoruSprite';

/** His drawing as it leaves a place, once a page draws him elsewhere. */
export function MoruFadesOut({ spot: { feet, size } }: { spot: MoruSpot }) {
  const cell = MORU_BODY[size].feet;
  return (
    <span
      aria-hidden
      data-testid="moru-fades-out"
      style={{ left: feet.x - cell.x, top: feet.y - cell.y }}
      className="pointer-events-none fixed z-20 opacity-0 transition-opacity duration-[var(--motion-fast)] ease-[var(--motion-ease)] starting:opacity-100"
    >
      {size === 32 ? <MoruFace face="portrait" /> : <MoruSprite size={size} state="resting" stepKey={null} held={HELD_CELL.resting} restMoves={false} />}
    </span>
  );
}
