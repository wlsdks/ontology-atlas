import type { Ref } from 'react';

/** The window-wide ground of a flight; `ref` is the point that moves, and a press on him turns him round. */
export function MoruFlightLayer({ ref, onTurnRound }: { ref: Ref<HTMLDivElement>; onTurnRound: () => void }) {
  return (
    <div aria-hidden data-testid="moru-flight" data-moru-own="" data-topology-camera-obstacle="none" className="pointer-events-none fixed inset-0 z-30 overflow-hidden">
      <div ref={ref} onPointerDown={onTurnRound} className="absolute top-0 left-0 size-0" />
    </div>
  );
}
