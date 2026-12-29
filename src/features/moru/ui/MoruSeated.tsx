import { cn } from '@/shared/lib/cn';

import { hitBox, MORU_BODY, type MoruSize } from '../model/body';
import type { TalkFacts } from '../model/shown-state';
import { MoruFace } from './MoruFace';
import { MoruSprite } from './MoruSprite';
import type { MoruSpot } from '../model/standing-spot';

/** In the panel he stands on the line of its head, at most this large. */
export const seatedSize = (size: MoruSize): MoruSize => (size === 32 ? 32 : 64);

/**
 * Moru in the open panel, whose own lines tell what he would. A press hides the panel, as its − beside
 * him does; that one is the control a keyboard and a screen reader meet.
 */
export function MoruSeated({ spot: { feet, size }, facts, stepKey, fadesIn, onHide }: {
  spot: MoruSpot;
  facts: TalkFacts;
  stepKey: string | null;
  /** He comes with the panel, not by a way of his own. */
  fadesIn: boolean;
  onHide: () => void;
}) {
  const state = facts.working ? 'working' : 'resting';
  const hit = hitBox(feet, size);
  const cell = MORU_BODY[size].feet;
  return (
    <div aria-hidden data-moru-own="" data-topology-camera-obstacle="none">
      <span data-testid="moru-seated-figure" style={{ left: feet.x - cell.x, top: feet.y - cell.y }} className={cn('pointer-events-none fixed z-20', fadesIn && 'transition-opacity delay-[var(--motion-fast)] duration-[var(--motion-fast)] ease-[var(--motion-ease)] starting:opacity-0')}>
        {size === 32 ? <MoruFace face={state === 'working' ? 'working' : 'portrait'} /> : <MoruSprite size={size} state={state} stepKey={stepKey} held={null} restMoves={false} />}
      </span>
      <button
        type="button"
        tabIndex={-1}
        data-testid="moru-seated"
        style={{ left: hit.left, top: hit.top, width: hit.right - hit.left, height: hit.bottom - hit.top }}
        className="fixed z-20 rounded-chip"
        onClick={onHide}
      />
    </div>
  );
}
