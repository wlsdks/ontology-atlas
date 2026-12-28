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
