import type { Spring } from '@/shared/motion/spring';

/** Where the pointer is over a stage, in its pixels, and how far the scene answers it: 0 for nobody, 1 in full. */
export interface ScenePointer {
  x: number;
  y: number;
  k: number;
}

/**
 * One moving picture of the website. `draw` is a pure function of its arguments, so any instant can be
 * drawn again: the last one is what stands still under reduced motion, and a test asks for the one it
 * wants. When to play, stop and rest is the player's (`playScene`), never the scene's.
 */
export interface Scene {
  /** The length of the play in milliseconds; `draw(total)` is the picture at rest. */
  readonly total: number;
  draw(ms: number, pointer?: ScenePointer): void;
  /** How the answer to the pointer comes and goes, for a scene whose object has weight. */
  readonly spring?: Spring;
  /** Frees what the scene holds beyond its stage, whose content the caller clears. */
  destroy?(): void;
}

/** What a scene is given besides its stage. `Text` is every string it shows or speaks. */
export interface SceneSurroundings<Text> {
  text: Text;
  /** Where the page's own text over the stage ends, in pixels from the stage's top. */
  textBottom(): number;
}

export type MountScene<Text> = (stage: HTMLElement, surroundings: SceneSurroundings<Text>) => Scene;
