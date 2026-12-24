import { sameFlatPicture, type FlatLayoutRequest } from "@/shared/lib/open-vault/flat-layout-client";
import type { FlatLayoutReply } from "@/shared/lib/open-vault/flat-layout-wire";

/**
 * The Flat layout one map has asked for and not drawn yet. A save that arrives meanwhile does not
 * restart it: the saved graph's build waits for its answer, whose positions then pin every domain the
 * save did not touch, so the map is drawn once, on the newest graph. A build that changed nothing the
 * layout reads (a badge, a date) takes that answer as its own. Anything else that changes the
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
  /** The answer of the layout waited for when `request` asks for the same picture, else `null`. */
  answered(request: FlatLayoutRequest): FlatLayoutReply | null;
  /** This build's request is out; `remember` keeps the positions of its answer as the next pins. */
  asked(request: FlatLayoutRequest, answer: Promise<FlatLayoutReply>, remember: (reply: FlatLayoutReply) => void): void;
}

export interface RunningLayouts {
  of(picture: LayoutPicture): RunningLayout;
  /**
   * The asked layout is on screen, so the drawn map is what pins the next one. Answers the domains a
   * layout overtaken on the way found no free place in: the drawn map stands on its places, and its
   * own layout, which found those concepts standing, no longer names them.
   */
  drawn(): readonly string[];
}

function samePicture(a: LayoutPicture, b: LayoutPicture): boolean {
  return a.folder === b.folder && a.area?.width === b.area?.width && a.area?.height === b.area?.height
    && a.labels === b.labels && a.structure === b.structure && a.attempt === b.attempt;
}

interface Running {
  picture: LayoutPicture;
  request: FlatLayoutRequest;
  /** Its settled answer, once a build has waited for it. */
  reply: FlatLayoutReply | null;
  remembered(): Promise<void>;
}

export function createRunningLayouts(): RunningLayouts {
  let running: Running | null = null;
  let crowded: { folder: string | null; domains: Set<string> } | null = null;
  const runningFor = (picture: LayoutPicture) => (running && samePicture(running.picture, picture) ? running : null);
  return {
    of: (picture) => ({
      ended: () => runningFor(picture)?.remembered() ?? null,
      answered: (request) => {
        const overtaken = runningFor(picture);
        return overtaken?.reply && sameFlatPicture(overtaken.request, request) ? overtaken.reply : null;
      },
      asked: (request, answer, remember) => {
        // Positions are remembered only for a build that waits: a drawn map remembers its own.
        const asked: Running = {
          picture,
          request,
          reply: null,
          // Ends the wait either way; the ask's own caller hears a failure.
          remembered: () => Promise.allSettled([answer]).then(([outcome]) => {
            if (outcome.status !== "fulfilled") return;
            remember(outcome.value);
            if (crowded?.folder !== picture.folder) crowded = { folder: picture.folder, domains: new Set() };
            for (const domain of outcome.value.crowded) crowded.domains.add(domain);
            if (outcome.value.outcome === "settled") asked.reply = outcome.value;
          }),
        };
        running = asked;
      },
    }),
    drawn: () => {
      const folder = running?.picture.folder;
      const left = crowded?.folder === folder ? [...(crowded?.domains ?? [])] : [];
      running = null;
      crowded = null;
      return left;
    },
  };
}
