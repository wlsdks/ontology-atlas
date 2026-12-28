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
  textBottom(stage: HTMLElement): number;
}

/**
 * Safari leaves a style that has arrived unapplied while another is on its way, and a scene that
 * measured its stage then would keep the wrong sizes. One that fails to come holds nothing up.
 */
async function stylesArrived(): Promise<void> {
  const awaited = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].filter(({ sheet }) => !sheet);
  await Promise.all(
    awaited.map(
      (link) =>
        new Promise<void>((resolve) => {
          link.addEventListener('load', () => resolve(), { once: true });
          link.addEventListener('error', () => resolve(), { once: true });
        }),
    ),
  );
}

/** Puts a fetched scene on a stage. */
export type StageScene = (stage: HTMLElement) => Scene;

/** Fetches an opening and the letters it paints. Nothing stands on a stage until the answer is called. */
export async function fetchScene(opening: Opening, { text, letters, textBottom }: StagedScene): Promise<StageScene> {
  const { fontFamily } = getComputedStyle(document.body);
  const monospace = getComputedStyle(document.documentElement).getPropertyValue('--font-mono');
  const [{ mount }] = await Promise.all([
    SCENES[opening](),
    // A face that cannot be fetched leaves the system's own, which still says it.
    ...[fontFamily, monospace].flatMap((family) => [400, 700].map((weight) => document.fonts.load(`${weight} 16px ${family}`, letters).catch(() => []))),
  ]);
  await stylesArrived();
  return (stage) => mount(stage, { text, textBottom: () => textBottom(stage) });
}
