import { useState } from 'react';

import { hasRouteFocus } from './route-focus-manager';

/**
 * The tab a screen shows. The menu's address names no tab, so pressed on the screen's own icon it
 * keeps the tab on show; any other address that names none means `opensOn`, and so does the menu's
 * when it opens the screen. `pressed` says the menu's address is on: the caller writes the tab into
 * it, since the marker that tells it apart leaves the address once the screen has focus. A tab the person
 * chooses takes the marker with it (`withoutRouteFocus`), or the choice would read as the press.
 */
export function useTabKeptOnMenuPress<Tab extends string>(search: object, named: Tab | undefined, opensOn: Tab): { tab: Tab; pressed: boolean } {
  const [shown, setShown] = useState<Tab | null>(null);
  const pressed = named === undefined && hasRouteFocus(search);
  const tab = named ?? (pressed ? (shown ?? opensOn) : opensOn);
  if (!pressed && shown !== tab) setShown(tab);
  return { tab, pressed };
}
