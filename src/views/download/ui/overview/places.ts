import { RAIL_ORDER, railDestinationsForVaultShape, railGroupStarts, type RailDestinationId } from '@/shared/config/destinations';
import type { PictureName } from '../app-picture/pictures';

interface PlacePicture {
  wide?: PictureName;
  phone?: PictureName;
  /** Its words under `places.<id>`; `alt` when it has none of its own. */
  alt?: string;
}

interface Place {
  /** Two that follow each other share a row on a wide window. */
  half?: true;
  pictures: readonly PlacePicture[];
}

/** What each screen of the app is shown with. Which screens, and their order, the app's rail says (`PLACE_IDS`). */
const PLACES = {
  map: { half: true, pictures: [{ wide: 'p-map' }] },
  architecture: { half: true, pictures: [{ wide: 'p-harness' }] },
  library: { pictures: [{ wide: 'p-library', phone: 'wiki-s' }] },
  forYou: { pictures: [{ wide: 'p-forYou', phone: 's-forYou' }] },
  workStatus: { pictures: [{ wide: 'p-workStatus', phone: 's-workStatus' }] },
  tickets: { pictures: [{ wide: 'p-tickets', phone: 'ticket-a' }, { phone: 'ticket-b', alt: 'changedAlt' }] },
  changes: { pictures: [{ wide: 'p-changes', phone: 'review-q' }, { phone: 'review-was', alt: 'thenAlt' }, { phone: 'review-is', alt: 'nowAlt' }] },
  git: { pictures: [{ wide: 'p-git', phone: 's-git' }] },
  agents: { pictures: [{ wide: 'p-agents', phone: 's-agents' }] },
  atlasHand: { pictures: [{ wide: 'p-atlasHand', phone: 's-atlasHand' }] },
  thisComputer: { pictures: [{ wide: 'p-thisComputer', phone: 's-thisComputer' }] },
  myConstellation: { pictures: [{ wide: 'p-myConstellation', phone: 's-myConstellation' }] },
} as const satisfies Partial<Record<RailDestinationId, Place>>;

export type PlaceId = keyof typeof PLACES;

export const placeOf = (id: PlaceId): Place => PLACES[id];

/** The tiles the app's rail has for a folder with a map of its code. */
const ON_THE_RAIL = railDestinationsForVaultShape(null);

/** The places in the rail's own order; each id is also the address of its place on the page. */
export const PLACE_IDS: readonly PlaceId[] = RAIL_ORDER.filter((id): id is PlaceId => ON_THE_RAIL.has(id) && id in PLACES);

/** The places above which the rail leaves a gap. */
export const GROUP_STARTS: ReadonlySet<PlaceId> = new Set([...railGroupStarts(PLACE_IDS)].map((index) => PLACE_IDS[index]!));
