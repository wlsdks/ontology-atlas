/**
 * The Flat layout one map has asked for and not drawn yet. A save that arrives meanwhile does not
 * restart it: the saved graph's build waits for its answer, whose positions then pin every domain the
 * save did not touch, so the map is drawn once, on the newest graph. Anything else that changes the
 * picture (the area, the labels, Arrange again, another folder) asks at once and outdates it.
 */

/** What decides a layout beside the graph a save changes. */
export interface LayoutPicture {
  folder: string | null;
  area: { width: number; height: number } | null;
  labels: object | null;
  structure: string;
  attempt: number;
}

export interface RunningLayout {
  /**
   * Resolves once the layout asked for the same picture has answered and its positions are
   * remembered, or has failed; `null` when there is none to wait for.
   */
  ended(): Promise<void> | null;
  /** This build's request is out; `remember` keeps the positions of its answer as the next pins. */
  asked<Reply>(answer: Promise<Reply>, remember: (reply: Reply) => void): void;
}

export interface RunningLayouts {
  of(picture: LayoutPicture): RunningLayout;
  /** The asked layout is on screen, so the drawn map is what pins the next one. */
  drawn(): void;
}

function samePicture(a: LayoutPicture, b: LayoutPicture): boolean {
  return a.folder === b.folder && a.area?.width === b.area?.width && a.area?.height === b.area?.height
    && a.labels === b.labels && a.structure === b.structure && a.attempt === b.attempt;
}

export function createRunningLayouts(): RunningLayouts {
  let running: { picture: LayoutPicture; remembered: () => Promise<void> } | null = null;
  return {
    of: (picture) => ({
      ended: () => (running && samePicture(running.picture, picture) ? running.remembered() : null),
      asked: (answer, remember) => {
        // Positions are remembered only for a build that waits: a drawn map remembers its own.
        running = { picture, remembered: () => answer.then(remember).catch(() => undefined) };
      },
    }),
    drawn: () => {
      running = null;
    },
  };
}
