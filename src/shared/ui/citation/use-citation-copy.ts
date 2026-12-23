import { useEffect } from 'react';

const ADDRESS = 'data-citation-address';

/** Copied text names each cited file by its full address, where the screen says it in short. */
function copyAddresses(event: ClipboardEvent) {
  const selection = window.getSelection();
  if (event.defaultPrevented || !event.clipboardData || !selection || selection.isCollapsed) return;
  const copied = document.createElement('div');
  for (let index = 0; index < selection.rangeCount; index += 1) copied.append(selection.getRangeAt(index).cloneContents());
  const citations = copied.querySelectorAll(`[${ADDRESS}]`);
  if (citations.length === 0) return;
  for (const citation of citations) {
    const words = citation.hasAttribute('data-citation-labelled') ? ` ${citation.textContent}` : '';
    citation.replaceWith(`${words} [${citation.getAttribute(ADDRESS)}]`);
  }
  // Only an element in the page has its lines laid out, which is what separates paragraphs in plain text.
  copied.style.cssText = 'position:fixed;left:-200vw;width:100vw';
  document.body.append(copied);
  event.clipboardData.setData('text/plain', copied.innerText ?? copied.textContent ?? '');
  copied.remove();
  event.clipboardData.setData('text/html', copied.innerHTML);
  event.preventDefault();
}

let citationsOnScreen = 0;

/** One listener for the page while any citation is on screen, so a selection across several reads the same. */
export function useCitationCopy() {
  useEffect(() => {
    if (citationsOnScreen === 0) document.addEventListener('copy', copyAddresses);
    citationsOnScreen += 1;
    return () => {
      citationsOnScreen -= 1;
      if (citationsOnScreen === 0) document.removeEventListener('copy', copyAddresses);
    };
  }, []);
}
