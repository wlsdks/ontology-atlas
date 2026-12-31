import { useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { Moru, MoruFadesOut, MoruFlightLayer, MoruSeated, moruShownPreference, moruSizeOf, moruSizePreference, panelMoveMs, placeInCorner, planFlight, runFlight, seatedSize, useMoruSpot, pagePlace, usePagePlace, useWindowSize, MORU_BODY, type CornerSpot, type MoruCorner, type MoruSize, type MoruTalk, type RunningFlight } from '@/features/moru';
import { PANEL_MOVE_MS } from '@/shared/config/agent/agent-panel';
import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';
import { usePanelPresence } from '@/shared/lib/render-timing/use-presence';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { useToast } from '@/shared/ui';

import { useFadesWithPage } from './use-fades-with-page';
import type { MoruInHand } from './use-panel-move';

/** His leaving drawing fades by itself; it is kept past that, so a late first frame cuts nothing off. */
const LEAVING_IS_KEPT_MS = 1_000;

/** The middle of the head under the panel's top; he keeps his x on every screen. */
const HEAD_MIDDLE = 47;
const seatOf = (size: MoruSize, panelTop: number): CornerSpot => ({ right: 24, line: panelTop + HEAD_MIDDLE + MORU_BODY[size].height / 2 });

interface MoruBesideThePanelProps {
  moruRef: RefObject<MoruInHand | null>;
  talk: MoruTalk;
  isPanelOpen: boolean;
  corner: MoruCorner;
  /** Changes when the screen's own controls have come to stand. */
  arrival: string;
  listsRequests?: boolean;
  /** Where the panel starts, for one that stands under the title bar. */
  panelTop?: number;
  /** Opens or hides the panel, he himself being pressed. */
  onPress: () => void;
  onShowConcept: (id: string) => void;
  onTakenOff: () => void;
}

/**
 * Moru over the screen: standing while the panel is hidden, in its head while it is open, and on his way
 * between the two. Between a page that draws him and the panel he makes no way: one fades as the other comes.
 */
export function MoruBesideThePanel({ moruRef, talk, isPanelOpen, corner, arrival, listsRequests, panelTop = 0, onPress, onShowConcept, onTakenOff }: MoruBesideThePanelProps) {
  const t = useTranslations('moru');
  const tChat = useTranslations('agentTalk');
  const toast = useToast();
  const reducedMotion = usePrefersReducedMotion();
  const chosen = moruSizeOf(moruSizePreference.use());
  const size = corner.tallest !== undefined && chosen > corner.tallest ? corner.tallest : chosen;
  const [isFlying, setFlying] = useState(false);
  const { spot, readAgain } = useMoruSpot(size, corner, arrival, !isPanelOpen && !isFlying);
  const window = useWindowSize();
  const seat = useMemo(() => ({ feet: placeInCorner(seatOf(seatedSize(size), panelTop), seatedSize(size), window), size: seatedSize(size) }), [panelTop, size, window]);
  const moverRef = useRef<HTMLDivElement | null>(null);
  const flightRef = useRef<RunningFlight | null>(null);
  const [wasHidden, setWasHidden] = useState(false);
  const isOnThePage = usePagePlace().door !== null;
  const fadesWithPage = useFadesWithPage(isPanelOpen);

  useImperativeHandle(moruRef, () => ({
    go(to, press) {
      const running = flightRef.current;
      // Turned round on his way, what he goes back past is still moving: his place is where he left it.
      const place = to === 'place' && !running ? readAgain() : spot;
      const from = running?.pointNow() ?? (to === 'seat' ? place?.feet : seat.feet);
      const end = to === 'seat' ? seat.feet : place?.feet;
      running?.cancel();
      flightRef.current = null;
      setWasHidden(to === 'place');
      const flies = press === 'flies' || (press === 'turns' && running !== null);
      const isThere = from && end && from.x === end.x && from.y === end.y;
      if (!flies || reducedMotion || isOnThePage || !place || !from || !end || isThere || !moverRef.current) {
        setFlying(false);
        return PANEL_MOVE_MS;
      }
      const flight = planFlight({ from, to: end, size: place.size, end: to, leavesSeat: running === null && to === 'place' });
      flightRef.current = runFlight(moverRef.current, flight, () => setFlying(false));
      setFlying(true);
      return running ? PANEL_MOVE_MS : panelMoveMs(flight, to);
    },
  }), [isOnThePage, readAgain, reducedMotion, seat, spot]);

  // He is drawn at the end of his way before the flight's own drawing goes, so no frame is without him.
  useLayoutEffect(() => {
    if (isFlying) return;
    flightRef.current?.cancel();
    flightRef.current = null;
  }, [isFlying]);
  const isStanding = spot !== null && !isPanelOpen && !isFlying;
  const isSeated = isPanelOpen || isFlying;
  useLayoutEffect(() => (isSeated ? pagePlace.sit() : undefined), [isSeated]);
  const inCorner = usePanelPresence(isStanding && !isOnThePage, LEAVING_IS_KEPT_MS);
  const inHead = usePanelPresence(isPanelOpen && !isFlying, LEAVING_IS_KEPT_MS);
  useLayoutEffect(() => {
    // The closed panel looked for its opener before he stood there again.
    if (isStanding && wasHidden && document.activeElement?.matches('body, main, [data-dock-frame="closed"] *, [data-dock-state="put-away"] *')) {
      document.querySelector<HTMLElement>('[data-testid="moru"]')?.focus({ preventScroll: true });
    }
  }, [isStanding, wasHidden]);
  useLayoutEffect(() => () => flightRef.current?.cancel(), []);

  const answer = (key: string, choice: 'allow_once' | 'reject_once') => {
    const response = chatWaits.respond(key, choice);
    if (response === 'answeredThere') toast.show(t('answeredThere'), 'info');
    else if (response === 'failed') toast.show(tChat('permission.answered.failed'), 'error');
    else toast.show(tChat(choice === 'allow_once' ? 'permission.answered.allow' : 'permission.answered.reject'), 'success');
  };

  return (
    <>
      <MoruFlightLayer ref={moverRef} onTurnRound={onPress} />
      <div data-fades-with-pane={fadesWithPage ? '' : undefined}>
        {spot && isStanding ? (
          <Moru
            spot={spot}
            corner={corner}
            talk={talk}
            justHidden={wasHidden}
            isListedHere={listsRequests}
            onOpenTalk={onPress}
            onSeeAll={onPress}
            onShowConcept={onShowConcept}
            onAnswer={answer}
            onTakenOff={() => {
              onTakenOff();
              toast.show(t('off.said'), 'info', { label: t('off.back'), onClick: () => moruShownPreference.write(true) });
            }}
          />
        ) : isPanelOpen && !isFlying && window.width > 0 ? (
          <MoruSeated spot={seat} facts={talk.facts} stepKey={talk.stepKey} fadesIn={isOnThePage} onHide={onPress} />
        ) : null}
        {spot && isStanding && isOnThePage && inCorner.exiting ? <MoruFadesOut spot={spot} /> : null}
        {isStanding && isOnThePage && inHead.exiting ? <MoruFadesOut spot={seat} /> : null}
      </div>
    </>
  );
}
