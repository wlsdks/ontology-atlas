/**
 * What another screen may answer of an Atlas conversation's open request, and how. `command` and
 * `outsideAccess` may be answered in place with that request's own `allow_once` or `reject_once`;
 * `openThere` is a write, a change to review, Allow held by a review, no `allow_once`, no request id,
 * or a turn that would end if answered away from its screen, so it is answered only in its conversation.
 */
export type ChatWaitAnswer =
  | AnsweredInPlace
  /** `becomes`: what may be answered in place once a review still being read lets it. */
  | { kind: 'openThere'; becomes?: AnsweredInPlace };

type AnsweredInPlace = { kind: 'command'; command: string; cwd: string | null } | { kind: 'outsideAccess'; path: string };
