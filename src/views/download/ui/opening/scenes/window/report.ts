import { between, easeOut, mix } from '../../../../lib/scene/easing';
import type { SceneText } from '../../../../lib/scene/scene';
import { element } from '../element';
import { added, code, removed, say, show } from './drawing';
import { EDITS, FILE_LEFT_OUT, type FileEdit } from './example';
import { ARRIVES, arrival, type Moment } from './timeline';
import styles from './window.module.css';

const LEFT_OUT_TOP = 54;
/** The changed files with their heading. */
const FILES_HEIGHT = 110;
const FILE_TOP = 32;
const FILE_HEIGHT = 26;
/** Where the changed files stand until the report comes in above them. */
const FILES_BEFORE_REPORT = 16;
const BAR_PER_LINE = 15;

function section(title: string, count: number, ...lines: (Node | string)[][]) {
  return element('div', styles.section, element('div', undefined, element('b', undefined, title), String(count)), ...lines.map((line) => element('p', undefined, ...line)));
}

function fileRow(edit: FileEdit, index: number) {
  const block = (className: string, lines: number) => {
    const part = element('span', className);
    part.style.width = `${BAR_PER_LINE * lines}px`;
    return part;
  };
  const bar = element('span', styles.changeBar, block(styles.addedBlock!, edit.added), ...(edit.removed ? [block(styles.removedBlock!, edit.removed)] : []));
  const row = element('div', styles.file, code(edit.name), added(edit.added), edit.removed ? removed(edit.removed) : element('span', undefined), bar);
  row.style.top = `${FILE_TOP + FILE_HEIGHT * index}px`;
  return { row, bar };
}

/** The agent's report: what was left out comes first and, at the end, comes forward and lights what is near it. */
export function report(text: SceneText) {
  const heading = element('div', styles.reportHeading, element('b', undefined, text('ended')), ' ', element('span', undefined, text('report')));
  const spill = element('div', styles.spill);
  const glow = element('div', styles.glow);
  const leftOut = section(text('left'), 1, [`${text('leftWhy')} `, code(FILE_LEFT_OUT)]);
  leftOut.classList.add(styles.leftOut!);
  leftOut.prepend(glow);
  leftOut.style.top = `${LEFT_OUT_TOP}px`;
  const unsure = section(text('unsure'), 2, [text('unsureWhat1')], [text('unsureWhat2')]);
  const decided = section(text('decided'), 1, [text('decidedWhat')]);

  const fileCount = element('span', undefined);
  const filesHeading = element('div', styles.file, element('span', undefined, `${text('files')} `, fileCount));
  const files = EDITS.map(fileRow);
  const changedFiles = element('div', undefined, filesHeading, ...files.map(({ row }) => row));

  const root = element('div', styles.report, element('div', undefined, heading, spill, leftOut, unsure, decided, changedFiles));
  let filesTop = 0;
  let largest = 1;

  return {
    root,
    /**
     * Stacks the report by the heights its own words take, so a longer language never runs into the
     * next part. What the window has no room for is left out whole.
     */
    layOut({ width, room, isShort }: { width: number; room: number; isShort: boolean }) {
      largest = width < 900 ? 1.04 : 1.13;
      const gap = isShort ? 10 : 12;
      let top = LEFT_OUT_TOP + leftOut.offsetHeight * largest + 20;
      unsure.style.top = `${top}px`;
      top += unsure.offsetHeight + gap;
      decided.style.display = '';
      if (isShort || top + decided.offsetHeight + gap + FILES_HEIGHT > room) decided.style.display = 'none';
      else {
        decided.style.top = `${top}px`;
        top += decided.offsetHeight + gap;
      }
      filesTop = top;
      changedFiles.style.visibility = top + FILES_HEIGHT > room ? 'hidden' : '';
    },
    draw({ t, rest, reportPanel, editsBegun, filesDown, lit, forward }: Moment) {
      root.style.transform = reportPanel < 1 ? `translateX(${((1 - reportPanel) * 102).toFixed(2)}%)` : 'none';

      changedFiles.style.transform = `translateY(${mix(FILES_BEFORE_REPORT, filesTop, filesDown).toFixed(1)}px)`;
      filesHeading.style.opacity = rest.toFixed(3);
      say(fileCount, String(editsBegun));
      files.forEach(({ row, bar }, index) => {
        const shown = arrival(t, ARRIVES.edits[index]!, 0.3);
        show(row, shown * rest);
        bar.style.transform = `scaleX(${shown.toFixed(3)})`;
      });

      show(heading, between(t, 4.2, 4.5) * rest);
      [unsure, decided].forEach((part, index) => {
        const shown = arrival(t, 4.4 + 0.08 * index, 0.35);
        show(part, shown * rest, 8 * (1 - shown));
      });
      const shown = easeOut(between(t, 4.3, 4.7));
      leftOut.style.opacity = (shown * mix(rest, 1, lit)).toFixed(3);
      leftOut.style.transform = `translateY(${(10 * (1 - shown) - 3 * forward).toFixed(2)}px) scale(${mix(1, largest, forward).toFixed(4)})`;
      glow.style.opacity = lit.toFixed(3);
      spill.style.opacity = lit.toFixed(3);
    },
  };
}
