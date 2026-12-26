import { WebglAddon } from '@xterm/addon-webgl';
import type { IDisposable, Terminal } from '@xterm/xterm';

import { afterPaint } from '@/shared/lib/scheduling/after-paint';

/** Shown terminals share one sheet of drawn letters, so clearing it must tell every one of them. */
const cards = new Set<WebglAddon>();

function redrawLetters() {
  for (const card of cards) card.clearTextureAtlas();
}

/** A page holds few graphics contexts and frees one only when it is collected; this gives it back now. */
function giveBackContext(canvases: readonly HTMLCanvasElement[]) {
  for (const canvas of canvases) canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
}

/**
 * The library gives its canvas a size in whole CSS pixels. On a dense screen that stretches an odd number of
 * device pixels by one, and the rows in the middle blur. It corrects this itself where the page can observe
 * device pixels. The macOS web view cannot, and rounds a canvas to whole CSS pixels whatever its style says,
 * so there the canvas stands at its number of device pixels and is scaled down to them.
 */
function standOnDevicePixels(canvases: readonly HTMLCanvasElement[]) {
  if ('devicePixelContentBoxSize' in ResizeObserverEntry.prototype) return;
  for (const { width, height, style } of canvases) {
    if (style.width === `${width}px` && style.height === `${height}px`) continue;
    Object.assign(style, { width: `${width}px`, height: `${height}px`, transform: `scale(${1 / window.devicePixelRatio})`, transformOrigin: '0 0' });
  }
}

/**
 * Draws on the graphics card, where block and line characters fill their cells without gaps. The page's
 * own text takes over when the card's context cannot be had or is taken away; `onLost` then measures again.
 */
export function drawOnGraphicsCard(terminal: Terminal, onLost: () => void): IDisposable {
  const canvasesHere = () => Array.from(terminal.element?.querySelectorAll('canvas') ?? []);
  let canvasesBefore = new Set(canvasesHere());
  const card = newCard(terminal);
  if (!card) return { dispose() {} };
  const canvases = canvasesHere().filter((canvas) => !canvasesBefore.has(canvas));
  cards.add(card);
  // The library draws a new sheet's plain Latin letters ahead, on a canvas outside the page, and puts that
  // canvas into the page with the first letter it shows. The web view draws a quarter thinner there, so the
  // sheet is drawn again once the canvas has come: all letters then have the stroke of the rest of the app.
  let sheetIsNew = true;
  canvasesBefore = new Set(canvasesHere());
  const newSheet = card.onChangeTextureAtlas(() => {
    sheetIsNew = true;
    canvasesBefore = new Set(canvasesHere());
  });
  const evenly = terminal.onRender(() => {
    standOnDevicePixels(Array.from(terminal.element?.querySelectorAll<HTMLCanvasElement>('.xterm-screen canvas') ?? []));
    if (!sheetIsNew || canvasesHere().every((canvas) => canvasesBefore.has(canvas))) return;
    sheetIsNew = false;
    afterPaint(redrawLetters);
  });
  let isGone = false;
  function dispose() {
    if (isGone) return;
    isGone = true;
    cards.delete(card!);
    newSheet.dispose();
    evenly.dispose();
    card!.dispose();
    giveBackContext(canvases);
  }
  card.onContextLoss(() => {
    dispose();
    onLost();
  });
  return { dispose };
}

function newCard(terminal: Terminal): WebglAddon | null {
  const card = new WebglAddon();
  try {
    terminal.loadAddon(card);
    return card;
  } catch {
    card.dispose();
    return null;
  }
}
