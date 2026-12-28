/**
 * One moving picture of the website. `draw` is a pure function of time, so any instant can be drawn
 * again: the last one is what stands still under reduced motion, and a test asks for the one it wants.
 */
export interface Scene {
  /** The length of the play in milliseconds; `draw(total)` is the picture at rest. */
  readonly total: number;
  draw(ms: number): void;
  /** Frees what the scene holds beyond its stage, whose content the caller clears. */
  destroy?(): void;
}

/** What a scene may ask about the page around its stage. */
export interface SceneSurroundings {
  /** Where the page's own text over the stage ends, in pixels from the stage's top. */
  textBottom(): number;
}
