import type { SceneText } from '../../../../lib/scene/scene';

/** One line of the slip. All lengths are in the slip's own units, which the scene scales to its stage. */
export interface SlipLine {
  /** Where it begins, from the head of the slip. */
  top: number;
  height: number;
  /** How long the printer waits after it, in milliseconds. */
  pause: number;
  left: string;
  right: string;
  size: number;
  bold: boolean;
  /** Part of what was left out, which burns through the paper. */
  burns: boolean;
  /** A dashed rule across the slip. */
  rule: boolean;
}

export interface Slip {
  lines: readonly SlipLine[];
  length: number;
  /** Where the part that burns begins and ends. */
  burnTop: number;
  burnFoot: number;
}

export const SLIP_WIDTH = 392;
export const ADDED = '+7';
export const REMOVED = '−2';

type LineLook = Partial<Omit<SlipLine, 'top' | 'height'>>;

/** The report as a till slip, from its head down. A short stage leaves out the count of changed files. */
export function slipOf(text: SceneText, short: boolean): Slip {
  const lines: SlipLine[] = [];
  let length = 0;
  const add = (height: number, look: LineLook = {}) => {
    lines.push({ top: length, height, pause: 0, left: '', right: '', size: 14, bold: false, burns: false, rule: false, ...look });
    length += height;
  };
  const burns = true;
  const bold = true;
  const rule = true;

  add(24);
  add(28, { left: 'Ontology Atlas', right: '08:56', bold, pause: 60 });
  add(12, { pause: 90 });

  add(11, { burns });
  add(25, { left: text('left'), right: '1', bold, burns, pause: 50 });
  add(33, { left: text('leftWhat'), size: 18, bold, burns, pause: 90 });
  add(22, { left: text('leftWhy1'), burns, pause: 30 });
  add(22, { left: text('leftWhy2'), burns, pause: 30 });
  add(13, { burns, pause: 150 });

  add(17);
  add(24, { left: text('unsure'), right: '2', bold, pause: 40 });
  add(22, { left: text('unsureWhat1'), pause: 40 });
  add(22, { left: text('unsureWhat2'), pause: 40 });
  add(28, { rule, pause: 60 });
  if (!short) {
    add(23, { left: text('changed'), right: `${ADDED} ${REMOVED}`, pause: 40 });
    add(28, { rule, pause: 50 });
  }
  add(21, { left: text('writtenBy1'), size: 13, pause: 30 });
  add(21, { left: text('writtenBy2'), size: 13, pause: 30 });
  add(short ? 22 : 34);

  const burning = lines.filter((line) => line.burns);
  const last = burning.at(-1)!;
  return { lines, length, burnTop: burning[0]!.top, burnFoot: last.top + last.height };
}
