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
  const canvasesBefore = new Set(terminal.element?.querySelectorAll('canvas'));
  const card = newCard(terminal);
  if (!card) return { dispose() {} };
  const canvases = Array.from(terminal.element?.querySelectorAll('canvas') ?? []).filter((canvas) => !canvasesBefore.has(canvas));
  cards.add(card);
  // The library draws the plain Latin letters ahead on a sheet outside the page and every other letter on
  // the same sheet inside it, where the web view draws them a quarter thinner. Drawing the sheet again
  // after the first frame gives all of them the thinner stroke, which is that of the rest of the app.
  let sheetIsNew = true;
  const newSheet = card.onChangeTextureAtlas(() => (sheetIsNew = true));
  const evenly = terminal.onRender(() => {
    if (!sheetIsNew) return;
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
