import type { Dispatch, RefObject, SetStateAction } from "react";

/**
 * A Library turn can outlive the page that started it: the person leaves while its card waits, comes
 * back and answers it on a new page. That page takes the turn over (its count, its flags, the report
 * it answers), and the turn's end shows on whichever Library page is mounted when it ends.
 */
export interface LibraryTurnInFlight {
  kind: string;
  generation: number;
  readOnly: boolean;
  check: boolean;
  outliving: boolean;
  reportEpoch: number;
}

/** A mounted Library page as a turn's end reads and writes it. */
export interface LibraryTurnPage<Answer, Report, Activity> {
  generation: { current: number };
  readOnly: { current: boolean };
  check: { current: boolean };
  outliving: { current: boolean };
  reportEpoch: { current: number };
  /** Whether this page is still mounted: a typed answer stands only in a conversation still open. */
  shown: { current: boolean };
  setTurnRunning: Dispatch<SetStateAction<boolean>>;
  setCompileRunning: Dispatch<SetStateAction<boolean>>;
  setLibraryWorkActivity: Dispatch<SetStateAction<Activity>>;
  setLastAnswer: Dispatch<SetStateAction<Answer>>;
  setDeskReport: Dispatch<SetStateAction<Report>>;
  /** Whether this page is the screen the person is on when the turn ends. */
  onShow: () => boolean;
  showReport: () => void;
}

const inFlight = new Map<string, LibraryTurnInFlight>();
const pages = new Map<string, RefObject<unknown>>();

export function beginLibraryTurn(folder: string, turn: LibraryTurnInFlight) {
  inFlight.set(folder, turn);
}

/** Ends the folder's turn of `generation`; a later turn's record stays. */
export function endLibraryTurn(folder: string, generation: number) {
  if (inFlight.get(folder)?.generation === generation) inFlight.delete(folder);
}

export function libraryTurnInFlight(folder: string): LibraryTurnInFlight | null {
  return inFlight.get(folder) ?? null;
}

/** Names `page` the folder's mounted Library page until the returned release. */
export function seatLibraryPage(folder: string, page: RefObject<unknown>): () => void {
  pages.set(folder, page);
  return () => {
    if (pages.get(folder) === page) pages.delete(folder);
  };
}

/** The folder's mounted Library page, else `own`: the page that started the turn, now gone. */
export function libraryPageOf<P>(folder: string, own: P): P {
  return (pages.get(folder)?.current as P | null | undefined) ?? own;
}
