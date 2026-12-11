import { annotateFilmMap } from './film-map-annotations';
import { placeFilmClusters } from './film-map-placement';
import type { FilmLayoutInput, FilmMapLayout } from './film-map-shapes';

/**
 * The film's map, laid out once per stage size and locale: the product's Flat map mark for mark,
 * placed so that no name, mark or line runs over another. Deterministic and seedless: the same
 * vault and stage give the same picture. Cost: the slot order tries every order of up to six
 * domains (d! orders, greedy beyond); label admission is O(n^2) over at most about sixty boxes. The
 * lit frame takes at most E + 2 rounds for E lit ends (E <= 9). A round routes E lines; a line tries
 * up to 32 bows (its 16, then all 16 again when the best breaks a rule), each sampled every 4 px
 * against the domains' names, the other ends and at most E + 1 claims, and priced against its
 * domain's other lines in O(E * 48 * 48).
 */
export function layoutFilmMap(input: FilmLayoutInput): FilmMapLayout {
  const placement = placeFilmClusters(input);
  const { stems, restArcs, restLabels, lit } = annotateFilmMap(input, placement);
  const { S, titleBox, captionBox, order, marks, clusters, pick, capRadius } = placement;
  return {
    sizes: S,
    w: input.w,
    h: input.h,
    titleBox,
    captionBox,
    order,
    marks,
    clusters,
    stems,
    restArcs,
    restLabels,
    lit,
    pick,
    capRadius,
  };
}
