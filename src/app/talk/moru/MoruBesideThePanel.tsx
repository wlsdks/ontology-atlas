import { useImperativeHandle, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { Moru, MoruFlightLayer, moruShownPreference, moruSizeOf, moruSizePreference, panelMoveMs, planFlight, runFlight, useMoruSpot, type MoruTalk, type RunningFlight } from '@/features/moru';
import { PANEL_MOVE_MS } from '@/shared/config/agent/agent-panel';
import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { useToast } from '@/shared/ui';

import type { MoruInHand } from './use-panel-move';

interface MoruBesideThePanelProps {
  moruRef: RefObject<MoruInHand | null>;
  talk: MoruTalk;
  isPanelOpen: boolean;
  /** Changes when the screen's own controls have come to stand. */
  arrival: string;
  /** Opens or hides the panel, he himself being pressed. */
  onPress: () => void;
  onShowConcept: (id: string) => void;
  onTakenOff: () => void;
}

/** Moru over the screen: standing while the panel is hidden, and on his way between his place and its header. */
export function MoruBesideThePanel({ moruRef, talk, isPanelOpen, arrival, onPress, onShowConcept, onTakenOff }: MoruBesideThePanelProps) {
  const t = useTranslations('moru');
  const tChat = useTranslations('acpChat');
  const toast = useToast();
  const reducedMotion = usePrefersReducedMotion();
  const size = moruSizeOf(moruSizePreference.use());
  const { spot, readAgain } = useMoruSpot(size, arrival);
  const moverRef = useRef<HTMLDivElement | null>(null);
  const flightRef = useRef<RunningFlight | null>(null);
  const [isFlying, setFlying] = useState(false);
  const [wasHidden, setWasHidden] = useState(false);

  useImperativeHandle(moruRef, () => ({
    go(to, press, seat) {
      const running = flightRef.current;
      // Turned round on his way, what he goes back past is still moving: his place is where he left it.
      const place = to === 'place' && !running ? readAgain() : spot;
      const from = running?.pointNow() ?? (to === 'seat' ? place?.feet : seat);
      const end = to === 'seat' ? seat : place?.feet;
      running?.cancel();
      flightRef.current = null;
      setWasHidden(to === 'place');
      const flies = press === 'flies' || (press === 'turns' && running !== null);
      if (!flies || reducedMotion || !from || !end || !moverRef.current) {
        delete document.documentElement.dataset.moruAway;
        setFlying(false);
        return PANEL_MOVE_MS;
      }
      const flight = planFlight({ from, to: end, size, end: to, leavesSeat: running === null && to === 'place' });
      document.documentElement.dataset.moruAway = '';
      flightRef.current = runFlight(moverRef.current, flight, () => {
        delete document.documentElement.dataset.moruAway;
        setFlying(false);
      });
      setFlying(true);
      return running ? PANEL_MOVE_MS : panelMoveMs(flight, to);
    },
  }), [readAgain, reducedMotion, size, spot]);

  // He is drawn at the end of his way before the flight's own drawing goes, so no frame is without him.
  useLayoutEffect(() => {
    if (isFlying) return;
    flightRef.current?.cancel();
    flightRef.current = null;
  }, [isFlying]);
  const isStanding = spot !== null && !isPanelOpen && !isFlying;
  useLayoutEffect(() => {
    // The closed panel looked for its opener before he stood there again.
    if (isStanding && wasHidden && document.activeElement?.matches('body, main, [data-dock-frame="closed"] *')) {
      document.querySelector<HTMLElement>('[data-testid="moru"]')?.focus({ preventScroll: true });
    }
  }, [isStanding, wasHidden]);
  useLayoutEffect(() => () => {
    flightRef.current?.cancel();
    delete document.documentElement.dataset.moruAway;
  }, []);

  const answer = (key: string, choice: 'allow_once' | 'reject_once') => {
    const response = chatWaits.respond(key, choice);
    if (response === 'answeredThere') toast.show(t('answeredThere'), 'info');
    else if (response === 'failed') toast.show(tChat('permission.answered.failed'), 'error');
    else toast.show(tChat(choice === 'allow_once' ? 'permission.answered.allow' : 'permission.answered.reject'), 'success');
  };

  return (
    <>
      <MoruFlightLayer ref={moverRef} onTurnRound={onPress} />
      {spot && isStanding ? (
        <Moru
          spot={spot}
          size={size}
          talk={talk}
          justHidden={wasHidden}
          onOpenTalk={onPress}
          onSeeAll={onPress}
          onShowConcept={onShowConcept}
          onAnswer={answer}
          onTakenOff={() => {
            onTakenOff();
            toast.show(t('off.said'), 'info', { label: t('off.back'), onClick: () => moruShownPreference.write(true) });
          }}
        />
      ) : null}
    </>
  );
}
