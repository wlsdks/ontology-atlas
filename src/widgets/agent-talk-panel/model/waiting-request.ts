const ANSWERS = '[data-testid="talk-permission-reject"], [data-testid="talk-permission-deferred"] button';

/**
 * Where a person answers the request a conversation waits on, or null while none is on show. It is the
 * control the card itself focuses when it opens, so a press elsewhere that leads here lands as it does.
 */
export function waitingRequestControl(): HTMLElement | null {
  return [...document.querySelectorAll<HTMLElement>(ANSWERS)].find((control) => !control.closest('[inert], [hidden]')) ?? null;
}
