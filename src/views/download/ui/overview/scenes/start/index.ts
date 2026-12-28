import { between, easeInOut, easeOut, mix, pressed, smooth } from '../../../../lib/scene/easing';
import type { MountScene } from '../../../../lib/scene/scene';
import { element, say, show } from '../../../opening/scenes/element';
import { hand } from '../shared/icons';
import { layOnStage, light, placeIn, readPlaces, travelling } from '../shared/pieces';
import shared from '../shared/shared.module.css';
import { REFUND_SEARCH } from '../shared/shop';
import { firstShot, type Shot } from './camera';
import styles from './start.module.css';
import { begunTalk, endedTalk, newTaskBox, reportPane, tasks, titleBar } from './window';

/** The rows of the list, as `task-list.module.css` sets them. */
const ROWS = { newTask: 52, task: 66 };
const BAR = 44;
const ROW_TOP = 10;
/** The sentence as it is typed, and as it reads in its row. */
const TYPED_PX = 20;
const ROW_PX = 15;

/** When things happen, in seconds. */
const PRESS = 1.32;
const SENT = PRESS + 0.08;
const BACK = 1.42;
const THERE = 2.95;
const PICK = 3.2;
const TOTAL_MS = 5000;

/**
 * One camera move. It begins so near that the sentence being typed is all there is, and as Start is
 * pressed it draws back until the whole window lies below: the sentence is one row among four. Then
 * the task that finished first is opened, and both halves of the page's claim stand in one pane.
 */
export const mount: MountScene = (stage, { text }) => {
  const bar = titleBar(text);
  const list = tasks(text);
  const begun = begunTalk(text);
  const ended = endedTalk(text);
  const pane = reportPane(text);
  const box = newTaskBox(text);
  const appWindow = element('div', `${shared.surface} ${styles.window}`, bar.root, list.root, begun, ended, pane.root, box.root);
  const sentence = text('refund');
  const traveller = travelling(sentence, styles.sentence);
  const pointer = hand();
  pointer.classList.add(styles.pointer!);
  const camera = element('div', styles.camera, appWindow);
  const lens = element('div', styles.lens, camera, traveller, pointer);
  const amber = light('amber', styles.amber);
  const lilac = light('lilac', styles.lilac);
  const veil = element('div', styles.veil);
  const foot = element('div', styles.foot);
  layOnStage(stage, styles.root, [amber, lilac, veil, foot], lens);
  stage.setAttribute('role', 'img');
  stage.setAttribute('aria-label', text('alt'));

  const places = readPlaces(appWindow, () => {
    const go = placeIn(appWindow, box.go);
    const name = placeIn(appWindow, list.fresh.title);
    return {
      box: placeIn(appWindow, box.root),
      typed: placeIn(appWindow, box.typed),
      row: { x: name.x, y: BAR + ROWS.newTask + ROWS.task * 2 + ROW_TOP },
      go: { x: go.x + go.width * 0.6, y: go.y + go.height * 0.55 },
      finished: { x: list.root.offsetWidth * 0.73, y: BAR + ROWS.newTask + ROWS.task * 3 + 36 },
    };
  });
  let shotFor = '';
  let shot: Shot = { scale: 1, x: 0, y: 0 };

  /** What steps back while the two findings speak; the report's own quiet parts are drawn with it below. */
  const quiet = [bar.where, list.newTask, list.stock.root, list.phone.root, list.fresh.root];
  const report = [
    { part: pane.how },
    { part: pane.leftOut },
    { part: pane.unchecked, isQuiet: true },
    { part: pane.changed, isQuiet: true },
    { part: pane.overlapping },
    { part: pane.files, isQuiet: true },
  ];

  return {
    total: TOTAL_MS,
    ignoresPointer: true,
    draw(ms) {
      const t = ms / 1000;
      const at = places();
      const page = `${window.innerWidth} ${window.innerHeight} ${stage.offsetWidth}`;
      if (page !== shotFor) [shotFor, shot] = [page, firstShot(stage, appWindow.offsetWidth, at.box)];

      const back = easeInOut(between(t, BACK, THERE));
      const scale = Math.exp(Math.log(shot.scale * mix(0.955, 1, smooth(between(t, 0, BACK)))) * (1 - back));
      const [left, top] = [shot.x * (1 - scale), shot.y * (1 - scale)];
      camera.style.transform = back >= 1 ? 'none' : `translate(${left.toFixed(2)}px, ${top.toFixed(2)}px) scale(${scale.toFixed(4)})`;
      veil.style.opacity = (1 - smooth(between(back, 0.5, 0.96))).toFixed(3);
      foot.style.opacity = (1 - smooth(between(back, 0.94, 1))).toFixed(3);
      bar.root.style.opacity = smooth(between(back, 0.45, 0.9)).toFixed(3);

      list.root.style.opacity = smooth(between(back, 0.05, 0.3)).toFixed(3);

      // Typed, sent, and on its way to its own row while the window is still coming into view.
      const sent = t >= SENT;
      const flight = easeInOut(between(t, SENT, THERE));
      const landed = flight >= 1;
      say(box.typed, sent ? '' : sentence.slice(0, Math.round(sentence.length * between(t, 0.25, 0.95))));
      box.caret.style.opacity = sent ? '0' : '1';
      box.go.style.transform = `scale(${pressed(between(t, PRESS - 0.1, PRESS + 0.12))})`;
      box.go.style.opacity = mix(0.5, 1, between(t, 0.8, 0.95)).toFixed(3);
      const gone = smooth(between(t, PRESS + 0.1, 1.95));
      show(box.root, 1 - gone, -14 * gone);
      // Carried in front of the camera, it never leaves the picture; it reaches its row's height first and slides in from the side.
      const from = { x: shot.x * (1 - shot.scale) + at.typed.x * shot.scale, y: shot.y * (1 - shot.scale) + at.typed.y * shot.scale };
      const size = Math.exp(mix(Math.log(shot.scale), Math.log(ROW_PX / TYPED_PX), flight));
      const down = 1 - (1 - flight) ** 2.4;
      traveller.style.opacity = sent && !landed ? '1' : '0';
      traveller.style.transform = `translate(${mix(from.x, at.row.x, flight).toFixed(2)}px, ${mix(from.y, top + at.row.y * scale, down).toFixed(2)}px) scale(${size.toFixed(4)})`;
      list.fresh.title.style.opacity = landed ? '1' : '0';
      list.fresh.mark.style.opacity = between(t, 2.85, 3).toFixed(3);
      list.fresh.doing.style.opacity = between(t, 2.9, 3.05).toFixed(3);
      list.fresh.says(t < 3.4 ? { words: text('justStarted') } : { code: REFUND_SEARCH });

      // The finished one steps down to make room.
      const room = easeInOut(between(t, 1.9, 2.45));
      list.finished.root.classList.toggle(list.moving, room > 0 && room < 1);
      list.stock.placeAt(0, ROWS);
      list.phone.placeAt(1, ROWS);
      list.fresh.placeAt(2, ROWS);
      list.finished.placeAt(2 + room, ROWS);

      // One hand: it presses Start, then the row that has something to say.
      const picked = t >= PICK;
      const walk = easeInOut(between(t, 2.1, 3.05));
      const come = easeOut(between(t, 0.72, 1.2));
      const press = pressed(between(t, PRESS - 0.1, PRESS + 0.12)) * pressed(between(t, PICK - 0.12, PICK + 0.12));
      const x = mix(mix(at.go.x + 120, at.go.x, come), at.finished.x, walk);
      const y = mix(mix(at.go.y + 70, at.go.y, come), at.finished.y, walk);
      const handSize = mix(1, Math.min(scale, 1.7), 0.8) * (1 - (1 - press) * 3);
      pointer.style.opacity = Math.min(between(t, 0.72, 0.95), 1 - between(t, 3.45, 3.8)).toFixed(3);
      pointer.style.transform = `translate(${(left + x * scale).toFixed(2)}px, ${(top + y * scale).toFixed(2)}px) scale(${handSize.toFixed(3)})`;
      list.newSelected.style.opacity = t < BACK ? '1' : '0';
      list.freshSelected.style.opacity = t >= 2.2 && !picked ? '1' : '0';
      list.finishedSelected.style.opacity = picked ? '1' : '0';
      say(bar.title, picked ? text('free') : t >= 2.7 ? sentence : '');
      bar.title.style.opacity = picked ? '1' : between(t, 2.7, 2.9).toFixed(3);

      // The new conversation, still empty, and then the one that was opened.
      const dim = mix(1, 0.58, smooth(between(t, 3.35, 3.75))) + 0.26 * smooth(between(t, 4.55, 5));
      show(begun, easeOut(between(t, 2.72, 2.98)) * (1 - smooth(between(t, PICK, PICK + 0.14))));
      const open = easeOut(between(t, PICK + 0.08, PICK + 0.42));
      show(ended, open * dim, 8 * (1 - open));
      const side = easeOut(between(t, 1.95, 2.5));
      show(pane.root, side, 0, 30 * (1 - side));
      show(pane.none, 1 - between(t, PICK, PICK + 0.12));
      report.forEach(({ part, isQuiet }, index) => {
        const here = easeOut(between(t, PICK + 0.1 + index * 0.04, PICK + 0.46 + index * 0.04));
        show(part, here * (isQuiet ? dim : 1), 8 * (1 - here));
      });
      for (const part of quiet) part.style.opacity = dim.toFixed(3);

      // Held, then what was left out, then what overlaps.
      const leftOut = easeOut(between(t, 3.75, 4.15)).toFixed(3);
      const overlapping = easeOut(between(t, 4.3, 4.7)).toFixed(3);
      pane.leftOut.style.setProperty('--lit', leftOut);
      pane.overlapping.style.setProperty('--lit', overlapping);
      amber.style.opacity = leftOut;
      lilac.style.opacity = overlapping;
    },
  };
};
