import type { CameraTarget } from "@/shared/lib/map-canvas/camera/camera";

/** What moves the camera for its own view and owes the place back when it closes. */
export type CameraBorrower = "workarounds" | "visits" | "path" | "set";

/** The place a borrower took over. */
export interface BorrowedPlace {
  /** Null when the map opened on the borrower, so there is no earlier place. */
  camera: CameraTarget | null;
  /** Whether the person had moved the camera there themselves. */
  userDriven: boolean;
  /** Whether that place was the whole map's fit, which is made again for the free map as it is by then. */
  overview: boolean;
  /** The person's gesture count then: a later count means they moved the map since. */
  gesture: number;
  folder: string | null;
}

export interface CameraBorrow extends BorrowedPlace {
  by: CameraBorrower;
}

/** A gesture count no map reaches, so a place kept with it is never given back. */
const LET_GO = -1;

/**
 * Who holds the camera, first to last opened, after the page changed what is open to `open`, and the
 * place to give back, null to leave the map where it stands. One that closes under another hands its
 * place up, and one that replaces another in the same change takes the place over, so the last to
 * close returns to where the person was. A map the person moved, or another folder's, is theirs. O(borrowers).
 */
export function settleBorrows(held: readonly CameraBorrow[], open: readonly CameraBorrower[], now: BorrowedPlace): { held: CameraBorrow[]; back: BorrowedPlace | null } {
  const next = held.filter((borrow) => borrow.folder === now.folder);
  let back: BorrowedPlace | null = null;
  for (let i = next.length - 1; i >= 0; i -= 1) {
    const gone = next[i]!;
    if (open.includes(gone.by)) continue;
    next.splice(i, 1);
    const above = next[i];
    if (above) {
      if (above.gesture === gone.gesture) next[i] = { ...gone, by: above.by };
    } else if (gone.gesture === now.gesture) back = placeOf(gone);
  }
  for (const by of open) {
    if (next.some((borrow) => borrow.by === by)) continue;
    next.push({ by, ...(back ?? now) });
    back = null;
  }
  return { held: next, back };
}

function placeOf({ camera, userDriven, overview, gesture, folder }: CameraBorrow): BorrowedPlace {
  return { camera, userDriven, overview, gesture, folder };
}

/** The person asked for the whole map meanwhile: nothing open takes them back from there. */
export function letBorrowsGo(held: readonly CameraBorrow[]): CameraBorrow[] {
  return held.map((borrow) => ({ ...borrow, gesture: LET_GO }));
}
