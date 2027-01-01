/** On a button that works only with the page's code. */
export const KEEPS_PRESS = { 'data-keeps-press': '' } as const;
/** Later than this the person gave up, and no browser opens a share sheet for the press. */
const GIVEN_UP_AFTER_MS = 5_000;

type WithPress = Window & { earlyPress?: { on: Element; atMs: number } };

/** Keeps the last press on such a button from the first paint on: a slow phone draws the page up to a second before its code runs. */
export const earlyPressScript = (): string =>
  'addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("[data-keeps-press]");if(b)window.earlyPress={on:b,atMs:performance.now()}})';

/** Whether `button` was pressed before its page's code ran. Asked once, as the code comes. */
export function takeEarlyPress(button: Element, nowMs = performance.now()): boolean {
  const page: WithPress = window;
  const press = page.earlyPress;
  if (press?.on !== button) return false;
  delete page.earlyPress;
  return nowMs - press.atMs < GIVEN_UP_AFTER_MS;
}
