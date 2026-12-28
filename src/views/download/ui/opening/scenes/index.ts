import type { Opening } from '../../../lib/scene/openings';
import type { MountScene, Scene, SceneText } from '../../../lib/scene/scene';

/** Each opening is a file of its own, so a visit fetches the one it shows. */
const SCENES: Record<Opening, () => Promise<{ mount: MountScene }>> = {
  map: () => import('./map'),
  receipt: () => import('./receipt'),
  word: () => import('./word'),
  window: () => import('./window'),
  compass: () => import('./compass'),
};

export interface StagedScene {
  text: SceneText;
  /** Every string of the scene at once: a canvas draws only letters the page has already fetched. */
  letters: string;
  textBottom(): number;
}

/** Fetches an opening and the letters it paints, then fills the stage with it. */
export async function stageScene(opening: Opening, stage: HTMLElement, { text, letters, textBottom }: StagedScene): Promise<Scene> {
  const { fontFamily } = getComputedStyle(stage);
  const monospace = getComputedStyle(document.documentElement).getPropertyValue('--font-mono');
  const [{ mount }] = await Promise.all([
    SCENES[opening](),
    // A face that cannot be fetched leaves the system's own, which still says it.
    ...[fontFamily, monospace].map((family) => document.fonts.load(`700 16px ${family}`, letters).catch(() => [])),
  ]);
  return mount(stage, { text, textBottom });
}
