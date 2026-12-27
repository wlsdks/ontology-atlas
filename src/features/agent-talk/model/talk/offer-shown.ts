import type { Offer, OpenAsk, TurnLimit } from '@/shared/contract/task-asks';
import { HIDDEN_OR_CONTROL_CHARACTER } from '@/shared/lib/agent-writes/hidden-character';

import type { ShownOffer } from './ask-the-person';

const MOST_NAMES = 3;
const LONGEST_NAME = 120;

const areSaid = (names: readonly string[]): boolean =>
  names.length > 0 && names.length <= MOST_NAMES && names.every((name) => name.trim() !== '' && name.length <= LONGEST_NAME && !HIDDEN_OR_CONTROL_CHARACTER.test(name));

/** Whether one line can say all that is allowed by it. */
function isPlain(offer: Offer): boolean {
  switch (offer.kind) {
    case 'rules': return areSaid(offer.rules);
    case 'folders': return areSaid(offer.folders);
    case 'mode': return offer.mode === 'acceptEdits';
  }
}

/**
 * The first choice Claude Code offered beside yes and no that a card can say plainly. Under a limit that would ask
 * again all the same it promises nothing, and a rule for a tool of Atlas names a server that is gone tomorrow. A fix
 * reads no settings file, so nothing kept in one would hold there.
 */
export function offerShownOf({ what, isAtlas, offers }: Pick<OpenAsk, 'what' | 'isAtlas' | 'offers'>, limit: TurnLimit, isFix = false): ShownOffer | null {
  if (isFix || isAtlas || limit === 'reads-only' || what.kind === 'plan' || what.kind === 'choice') return null;
  const holds = (offer: Offer) => limit === 'follows' || (what.kind === 'command' && offer.kind === 'rules');
  const at = offers.findIndex((offer) => holds(offer) && isPlain(offer));
  return at < 0 ? null : { at, offer: offers[at]! };
}
