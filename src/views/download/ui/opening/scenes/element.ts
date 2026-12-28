/** Builds one element of a scene. Strings become text, never markup. */
export function element<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className: string | undefined, ...children: (Node | string)[]): HTMLElementTagNameMap[Tag] {
  const made = document.createElement(tag);
  if (className) made.className = className;
  made.append(...children);
  return made;
}

/** The canvas a scene paints on, which says nothing to a screen reader: the scene's text beside it does. */
export function paintedCanvas(className: string | undefined): HTMLCanvasElement {
  const canvas = element('canvas', className);
  canvas.setAttribute('aria-hidden', 'true');
  return canvas;
}

/** Changes the words of an element only when they differ, so a frame lays out no text it already has. */
export function say(target: HTMLElement, words: string): void {
  if (target.textContent !== words) target.textContent = words;
}

/** What cannot be seen is hidden, so no reader or keyboard meets it either. */
export function show(target: HTMLElement, opacity: number, down = 0, right = 0): void {
  target.style.opacity = opacity.toFixed(3);
  target.style.visibility = opacity <= 0 ? 'hidden' : '';
  target.style.transform = down || right ? `translate(${right.toFixed(1)}px, ${down.toFixed(1)}px)` : 'none';
}
