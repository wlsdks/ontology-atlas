import { onTheTitleBar } from '@/features/moru';
import { DESTINATION_ADDRESS, type DestinationId } from '@/shared/config/destinations';
import { screenPathOf } from '@/shared/lib/navigation/app-address';
import { keepsRoute } from '@/shared/lib/navigation/nav-destination';

/**
 * The pages the app's talk stands beside: each folds for the width the panel leaves it. A page that docks a
 * conversation of its own (a project, an organization's, the Wiki's pages and sources) is not one meanwhile: he stands
 * there for that one (`StandingPageDock`). Teach, whose page is its conversation, Work, which shows an agent's terminal, and Tickets,
 * whose two halves need the width, have neither.
 */
const PAGES = ['library', 'forYou', 'changes', 'git', 'architecture', 'automations', 'projects', 'agents', 'atlasHand', 'thisComputer', 'myConstellation'] as const satisfies readonly DestinationId[];
const PAGE_PATHS = [...PAGES.map((page) => screenPathOf(DESTINATION_ADDRESS[page])), screenPathOf({ to: '/$locale/docs/' })];

export const ON_THE_BAR = onTheTitleBar('page');

const MAP_PATHS = [screenPathOf(DESTINATION_ADDRESS.map), '/'];

/** Whose place Moru keeps on a screen, the map's or the pages'; null where he and the talk have none. */
export type TalkPlace = 'map' | 'page';

export function talkPlaceOf(path: string): TalkPlace | null {
  if (MAP_PATHS.some((screen) => keepsRoute(screen, path))) return 'map';
  return PAGE_PATHS.some((screen) => keepsRoute(screen, path)) ? 'page' : null;
}
