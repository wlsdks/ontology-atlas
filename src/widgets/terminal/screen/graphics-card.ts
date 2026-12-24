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
