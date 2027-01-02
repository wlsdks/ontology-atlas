import { createContext, use, useMemo, type ReactNode } from "react";

import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";

import { placeId, type GitPlace } from "../lib/git-place";
import { placeRows, type PlaceRow } from "../lib/side-rows";
import { useAgentChanges } from "../model/agents/use-agent-changes";
import { useGithubAnswer } from "../model/github/use-github";

export type Reading = "ontology" | "documents" | null;

interface Places {
  rows: readonly PlaceRow[];
  open: GitPlace;
  reading: Reading;
  /** The sidebar lies over the page and holds them. */
  isCovered: boolean;
  onOpen: (place: GitPlace) => void;
}

const PlacesOver = createContext<Places | null>(null);
/** The places a head over the page shows; `null` while the sidebar stands beside it. */
export const usePlacesOver = (): Places | null => use(PlacesOver);
export const useIsSideFolded = (): boolean => usePlacesOver() !== null;

/** Of a place among the heads' presses: each place has a head of its own, which comes with it. */
const OPEN_PRESS = (place: GitPlace) => `[data-testid="git-places"] [data-place="${placeId(place)}"][aria-current="page"]`;

/** Gives the page's heads the places of a sidebar that does not stand beside it. */
export function SideFoldedOver({ isAway, isCovered, vaultPath, changes, open, reading, onOpen, children }: {
  isAway: boolean;
  /** Uncommitted files; `null` before they are counted. */
  changes: number | null;
  vaultPath: string;
  children: ReactNode;
} & Omit<Places, "rows">) {
  const intent = useFocusIntent();
  const hasGithub = useGithubAnswer()?.hasPlace ?? false;
  const hasAgents = (useAgentChanges(isAway ? vaultPath : null).changes?.requests.length ?? 0) > 0 || open.kind === "agents";
  const places = useMemo<Places | null>(
    () =>
      isAway
        ? {
            rows: placeRows({ changes, hasAgents, hasGithub, hasOntology: reading !== null }),
            open,
            reading,
            isCovered,
            onOpen: (place) => {
              onOpen(place);
              intent.focus(() => document.querySelector<HTMLElement>(OPEN_PRESS(place)), { preventScroll: true });
            },
          }
        : null,
    [isAway, isCovered, changes, hasAgents, hasGithub, open, reading, onOpen, intent],
  );
  return <PlacesOver value={places}>{children}</PlacesOver>;
}
