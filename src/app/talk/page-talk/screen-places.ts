import type { MoruCorner } from '@/features/moru';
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

/** On the line under the title bar, his right edge where the map has it. */
export const ON_THE_BAR: MoruCorner = { right: 24, line: 44, tallest: 64, place: 'page' };

const MAP_PATHS = [screenPathOf(DESTINATION_ADDRESS.map), '/'];

/** Where on a screen the talk and Moru stand: under the map's own row, or on a page's title bar; null where they have no place. */
export type TalkPlace = 'map' | 'page';

export function talkPlaceOf(path: string): TalkPlace | null {
  if (MAP_PATHS.some((screen) => keepsRoute(screen, path))) return 'map';
  return PAGE_PATHS.some((screen) => keepsRoute(screen, path)) ? 'page' : null;
}
