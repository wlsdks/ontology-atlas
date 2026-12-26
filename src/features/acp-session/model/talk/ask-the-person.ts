import type { Offer } from '@/shared/contract/task-asks';
import { holdFor } from '@/shared/lib/scheduling/delays';

import type { PendingPermission } from '../permissions/ask-permission';
import type { OpenAskSlots } from '../permissions/refuse-open-ask';
import { ALLOW_ONCE, answersAll } from './ask-of-talk';

/** What the person pressed on the card of a question. */
export type Pressed = { kind: 'allow-once' } | { kind: 'allow-as-offered'; offer: number } | { kind: 'refuse' } | { kind: 'choose'; picked: string[][] };

/** One of the choices Claude Code offered beside yes and no, by its place among them. */
export interface ShownOffer {
  at: number;
  offer: Offer;
}

interface PersonAsked {
  /** What the card shows; its answers are added here. */
  card: Omit<PendingPermission, 'resolve' | 'choose' | 'offer'>;
  offer: ShownOffer | null;
  slots: OpenAskSlots;
  /** Aborts when the question is over without this card. */
  isOver: AbortSignal;
  /** How long an allowed change of the map stands on the screen before it is let go. */
  settleMs: number;
  onPressed: (pressed: Pressed) => void;
}

/** Shows the card of one question and answers with what the person pressed; `null` where it closed without them. */
export function askThePerson({ card, offer, slots, isOver, settleMs, onPressed }: PersonAsked): Promise<Pressed | null> {
  const { pendingResolverRef, permissionDecisionTimerRef, setPending } = slots;
  const { request } = card;
  return new Promise((resolve) => {
    let isPressed = false;
    const close = (pressed: Pressed | null) => {
      isPressed = true;
      isOver.removeEventListener('abort', leave);
      pendingResolverRef.current = null;
      setPending(null);
      resolve(pressed);
    };
    const leave = () => close(null);
    const press = (pressed: Pressed) => {
      if (isPressed) return;
      isPressed = true;
      onPressed(pressed);
      if (settleMs === 0 || pressed.kind !== 'allow-once' || request.reviewKind !== 'ontology-write') return close(pressed);
      setPending(null);
      permissionDecisionTimerRef.current = holdFor(() => {
        permissionDecisionTimerRef.current = null;
        close(pressed);
      }, settleMs);
    };
    if (isOver.aborted) return resolve(null);
    isOver.addEventListener('abort', leave, { once: true });
    pendingResolverRef.current = leave;
    setPending({
      ...card,
      resolve: (optionId) => press({ kind: optionId === ALLOW_ONCE ? 'allow-once' : 'refuse' }),
      ...(offer ? { offer: { ...offer.offer, take: () => press({ kind: 'allow-as-offered', offer: offer.at }) } } : {}),
      ...(request.onlyPerson === 'choice' ? { choose: (picked: string[][]) => { if (answersAll(request.questions ?? [], picked)) press({ kind: 'choose', picked }); } } : {}),
    });
  });
}
