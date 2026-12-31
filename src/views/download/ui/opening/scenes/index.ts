import type { Opening } from '../../../lib/scene/openings';
import { fetchStaged, type StagedScene, type StageScene } from '../../../lib/scene/fetch-scene';
import type { MountScene } from '../../../lib/scene/scene';

/** Each drawn opening is a file of its own, so a visit fetches the one it shows. */
const SCENES: Record<Opening, () => Promise<{ mount: MountScene }>> = {
  map: () => import('./map'),
  receipt: () => import('./receipt'),
  word: () => import('./word'),
  compass: () => import('./compass'),
};

/** The receipt as itself: a phone's page takes its slip out of the machine. */
export const fetchReceipt = (staged: StagedScene) => fetchStaged(() => import('./receipt'), staged);

/** Fetches a drawn opening and the letters it paints. */
export const fetchScene = (opening: Opening, staged: StagedScene): Promise<StageScene> => fetchStaged(SCENES[opening], staged);
