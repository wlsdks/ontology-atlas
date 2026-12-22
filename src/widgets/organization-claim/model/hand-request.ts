/** The kinds a screen asks the map to open its form on: the one that would fill that screen. */
export type HandKind = 'unit' | 'work' | 'commitment' | 'goal';

/*
 * Held in memory between a press of "Add by hand" and the map's arrival, never in the address: a
 * reload, or Back and Forward, must not open the form again.
 */
let asked: { rootPath: string; kind: HandKind } | null = null;

export function askToAddByHand(rootPath: string, kind: HandKind): void {
  asked = { rootPath, kind };
}

/** The kind asked for in this folder, once. A request made in another folder is let go. */
export function takeHandRequest(rootPath: string): HandKind | null {
  const request = asked;
  asked = null;
  return request?.rootPath === rootPath ? request.kind : null;
}
