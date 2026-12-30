const TAKES_TEXT = 'input, textarea, [contenteditable=""], [contenteditable="true"], .xterm';
const LEADS_OUT = 'a[href^="http:"], a[href^="https:"]';

/** The web view's own menu helps with text and with a link that leads out; elsewhere it offers Reload, which drops typed text. */
function hasUseForWebViewMenu(target: EventTarget | null, selection: Selection | null): boolean {
  if (!(target instanceof Element)) return false;
  const isOnSelectedWords = selection !== null && selection.toString().trim() !== '' && selection.getRangeAt(0).intersectsNode(target);
  return isOnSelectedWords || target.closest(`${TAKES_TEXT}, ${LEADS_OUT}`) !== null;
}

/** Keeps the web view's menu away where Atlas has none of its own. Listens last, so a menu of a screen has answered by then. */
export function hideIdleWebViewMenu(page: Window = window): () => void {
  const onContextMenu = (event: MouseEvent) => {
    if (!hasUseForWebViewMenu(event.target, page.getSelection())) event.preventDefault();
  };
  page.addEventListener('contextmenu', onContextMenu);
  return () => page.removeEventListener('contextmenu', onContextMenu);
}
