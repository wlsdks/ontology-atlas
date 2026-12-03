import { useNavigate } from '@tanstack/react-router';
import { useCommittedAddress } from '@/shared/lib/navigation/use-committed-address';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { withSearch, type AppAddress } from '@/shared/lib/navigation/app-address';
import { requestAgentChat } from '@/shared/lib/agent-chat/agent-chat-intent';
import { beginMapNavigation } from '@/shared/lib/navigation/map-navigation-pending';
import { isMapCanvasRoute, stripLocalePrefix } from '@/shared/lib/navigation/nav-destination';
import { navigateWithViewTransition } from '@/shared/lib/navigation/route-view-transition';

import type { ScheduledRun } from '../model/scheduled-run';
import { isUnknownsTurn } from '../model/turn-run';
import { workRuns, type TurnDoor, type WorkRunDoor } from '../model/work-run-store';

export function useCheckDoor() {
  const navigate = useNavigate({ from: '/$locale' });
  return (kind: WorkRunDoor) => {
    workRuns.openDoor(kind);
    navigateWithViewTransition(DESTINATION_ADDRESS.library, () => void navigate(DESTINATION_ADDRESS.library));
  };
}

/**
 * A turn's door opens the screen that started it, which seats the turn's conversation or the page
 * it wrote: Unknowns for its own turns, the Library for any other.
 */
export function useTurnDoor() {
  const navigate = useNavigate({ from: '/$locale' });
  return (door: TurnDoor) => {
    const entry = workRuns.read().runs.get(`turn:${door.turnId}`);
    const address = entry?.kind === 'turn' && isUnknownsTurn(entry.run) ? DESTINATION_ADDRESS.unknowns : DESTINATION_ADDRESS.library;
    workRuns.openTurnDoor(door);
    navigateWithViewTransition(address, () => void navigate(address));
  };
}

/** How long a door off the map keeps asking the map's conversation to open while the map loads. */
export const MAP_CONVERSATION_WAIT_MS = 15_000;
const ASK_AGAIN_MS = 200;

/**
 * Opens the map's conversation, where a mapping run's row lives, with nothing sent: a request
 * without a prompt only opens the dock. Off the map it goes there first and asks again until the
 * map's dock accepts, since a queued request without a runtime is dropped.
 */
export function useMapConversationDoor() {
  const navigate = useNavigate({ from: '/$locale' });
  const pathname = stripLocalePrefix(useCommittedAddress().pathname);
  return () => {
    if (requestAgentChat(null, null)) return;
    if (!isMapCanvasRoute(pathname)) {
      beginMapNavigation(() => void navigate(DESTINATION_ADDRESS.map), pathname + window.location.search);
    }
    const until = Date.now() + MAP_CONVERSATION_WAIT_MS;
    const timer = window.setInterval(() => {
      if (requestAgentChat(null, null) || Date.now() >= until) window.clearInterval(timer);
    }, ASK_AGAIN_MS);
  };
}

/** Where a scheduled run's result is read: its schedule's history, landing on its own entry. */
export function scheduledRunAddress(run: ScheduledRun): AppAddress {
  return withSearch(DESTINATION_ADDRESS.automations, { kind: run.lane, round: run.roundId, run: run.id });
}

export function useOpenScheduledRun() {
  const navigate = useNavigate({ from: '/$locale' });
  return (run: ScheduledRun) => {
    workRuns.closeRun(`scheduled:${run.id}`);
    const address = scheduledRunAddress(run);
    navigateWithViewTransition(address, () => void navigate(address));
  };
}

