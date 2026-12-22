/**
 * What another screen may answer of an Atlas conversation's open request, and how. `command` and
 * `outsideAccess` may be answered in place with that request's own `allow_once` or `reject_once`;
 * `openThere` is a write, a change to review, Allow held by a review, no `allow_once`, no request id,
 * or a turn that would end if answered away from its screen, so it is answered only in its conversation.
 */
export type ChatWaitAnswer =
  | { kind: 'command'; command: string; cwd: string | null }
  | { kind: 'outsideAccess'; path: string }
  | { kind: 'openThere' };
