import { withTimeout } from '@/shared/lib/scheduling/with-timeout';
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

/** How long a picture waits for letters that neither come nor fail. */
const LETTERS_WAIT_MS = 3000;

/** Fetches the letters a canvas paints. A face that does not come leaves the system's own, which still says it. */
function lettersArrived(letters: string): Promise<unknown> {
  const { fontFamily } = getComputedStyle(document.body);
  const monospace = getComputedStyle(document.documentElement).getPropertyValue('--font-mono');
  const faces = [fontFamily, monospace].flatMap((family) => [400, 700].map((weight) => document.fonts.load(`${weight} 16px ${family}`, letters)));
  // eslint-disable-next-line no-restricted-syntax -- nothing reads the answer: late letters only mean the system face
  return withTimeout(Promise.allSettled(faces), LETTERS_WAIT_MS).catch(() => null);
}

/** Puts a fetched scene on a stage. */
export type StageScene = (stage: HTMLElement) => Scene;

/** Fetches an opening and the letters it paints. Nothing stands on a stage until the answer is called. */
export async function fetchScene(opening: Opening, { text, letters, textBottom }: StagedScene): Promise<StageScene> {
  const [{ mount }] = await Promise.all([SCENES[opening](), lettersArrived(letters)]);
  await stylesArrived();
  return (stage) => mount(stage, { text, textBottom: () => textBottom(stage) });
}
