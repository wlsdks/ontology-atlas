import { afterEach, expect, it } from 'vitest';

import { focusWhenDrawn } from './focus-when-drawn';

afterEach(() => { document.body.replaceChildren(); });

function panelWaitingForItsBox() {
  const panel = document.createElement('div');
  document.body.append(panel);
  const box = document.createElement('textarea');
  box.disabled = true;
  const land = () => {
    panel.querySelector<HTMLElement>('textarea:not(:disabled)')?.focus();
    return document.activeElement === box;
  };
  return { panel, box, land };
}

const domChangesTold = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });

it('lands once the box is drawn and takes text, and not again after that', async () => {
  const { panel, box, land } = panelWaitingForItsBox();
  focusWhenDrawn(panel, land);
  panel.append(box);
  await domChangesTold();
  expect(box).not.toHaveFocus();
  box.disabled = false;
  await domChangesTold();
  expect(box).toHaveFocus();
  box.blur();
  panel.append(document.createElement('p'));
  await domChangesTold();
  expect(box).not.toHaveFocus();
});

it.each(['keydown', 'pointerdown'])('gives up at the person\'s next %s', async (gesture) => {
  const { panel, box, land } = panelWaitingForItsBox();
  focusWhenDrawn(panel, land);
  window.dispatchEvent(new Event(gesture));
  box.disabled = false;
  panel.append(box);
  await domChangesTold();
  expect(box).not.toHaveFocus();
});

it('lands again where the step that drew the box takes it out and puts it back', async () => {
  const { panel, box, land } = panelWaitingForItsBox();
  box.disabled = false;
  panel.append(box);
  focusWhenDrawn(panel, land);
  document.body.append(box);
  panel.append(box);
  expect(box).not.toHaveFocus();
  await domChangesTold();
  expect(box).toHaveFocus();
});
