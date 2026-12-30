import { withTimeout } from '@/shared/lib/scheduling/with-timeout';
import type { Scene, SceneSurroundings, SceneText } from './scene';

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
export type StageScene<S extends Scene = Scene> = (stage: HTMLElement) => S;

/** Fetches a scene and the letters it paints. Nothing stands on a stage until the answer is called. */
export async function fetchStaged<S extends Scene>(
  load: () => Promise<{ mount: (stage: HTMLElement, surroundings: SceneSurroundings) => S }>,
  { text, letters, textBottom }: StagedScene,
): Promise<StageScene<S>> {
  const [{ mount }] = await Promise.all([load(), lettersArrived(letters)]);
  await stylesArrived();
  return (stage) => mount(stage, { text, textBottom: () => textBottom(stage) });
}
