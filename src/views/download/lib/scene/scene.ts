import type { Spring } from '@/shared/motion/spring';

/** Where the pointer is over a stage, in its pixels, and how far the scene answers it: 0 for nobody, 1 in full. */
export interface ScenePointer {
  x: number;
  y: number;
  k: number;
}

/** A second play of a scene, begun by a press inside it; `draw(total)` is where it rests. */
export interface SceneAct {
  readonly total: number;
  draw(ms: number): void;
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
  /** The scene has controls of its own and does not answer the pointer. */
  readonly ignoresPointer?: true;
  /** How the answer to the pointer comes and goes, for a scene whose object has weight. */
  readonly spring?: Spring;
  /** What a press on an element with `data-act="<name>"` inside the stage plays, from the resting picture. */
  readonly acts?: Readonly<Record<string, SceneAct>>;
  /** Frees what the scene holds beyond its stage, whose content the caller clears. */
  destroy?(): void;
}

/** One string of a scene by its key, in the reader's language; `values` fill its blanks. */
export type SceneText = (key: string, values?: Record<string, string | number>) => string;

/** What a scene is given besides its stage. */
export interface SceneSurroundings {
  /** Every string the scene shows or speaks. The code and file names of its invented example are its own. */
  text: SceneText;
  /** Where the page's own text over the stage ends, in pixels from the stage's top. */
  textBottom(): number;
  /** Where that text ends to the right, for a scene whose words stand beside its picture. */
  textRight?(): number;
}

/** Fills an empty stage and hands over what draws on it. */
export type MountScene = (stage: HTMLElement, surroundings: SceneSurroundings) => Scene;
