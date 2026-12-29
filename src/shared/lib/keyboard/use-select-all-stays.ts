import { useEffect } from "react";

/** Text a person reads as one piece, which Select All takes whole. */
const READ_AS_ONE = "article, pre";

/** Select All starts on the page itself; a drag, a double press and a field start on what is under them. */
const isSelectAll = ({ target }: Event) => target === document.body || target === document.documentElement;

function selectOnlyTheText(event: Event) {
  if (!isSelectAll(event)) return;
  event.preventDefault();
  const selection = window.getSelection();
  const at = selection?.anchorNode;
  const text = (at instanceof Element ? at : at?.parentElement)?.closest(READ_AS_ONE);
  if (text) selection?.selectAllChildren(text);
}

/** Select All, by key or from the menu bar, takes the text the person last pressed in, never the app's own buttons and lists. */
export function useSelectAllStays() {
  useEffect(() => {
    document.addEventListener("selectstart", selectOnlyTheText);
    return () => document.removeEventListener("selectstart", selectOnlyTheText);
  }, []);
}
