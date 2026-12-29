import type { DrawnOpening } from '../../../lib/scene/openings';
import { fetchStaged, type StagedScene, type StageScene } from '../../../lib/scene/fetch-scene';
import type { MountScene } from '../../../lib/scene/scene';

/** Each drawn opening is a file of its own, so a visit fetches the one it shows. */
const SCENES: Record<DrawnOpening, () => Promise<{ mount: MountScene }>> = {
  map: () => import('./map'),
  receipt: () => import('./receipt'),
  word: () => import('./word'),
  compass: () => import('./compass'),
};

/** Fetches a drawn opening and the letters it paints. */
export const fetchScene = (opening: DrawnOpening, staged: StagedScene): Promise<StageScene> => fetchStaged(SCENES[opening], staged);
