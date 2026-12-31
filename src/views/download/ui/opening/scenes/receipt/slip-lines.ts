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
  width: number;
  length: number;
  /** So much of it can stand out of the slot as a whole: no line is cut there, and something has been said. */
  restsAt: number;
  /** Where the part that burns begins and ends. */
  burnTop: number;
  burnFoot: number;
}

export const ADDED = '+6';
export const REMOVED = '−1';

type LineLook = Partial<Omit<SlipLine, 'top' | 'height'>>;

/** The report as a till slip, from its head down. A short stage leaves out the count of changed files, a very short one (`brief`) all but what was left out; a phone's slip is narrower, not smaller. */
export function slipOf(text: SceneText, { short, narrow, brief = false }: { short: boolean; narrow: boolean; brief?: boolean }): Slip {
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
  add(33, { left: text('leftWhat'), size: narrow ? 16.5 : 18, bold, burns, pause: 90 });
  const saidWhat = length;
  add(22, { left: text('leftWhy1'), burns, pause: 30 });
  add(22, { left: text('leftWhy2'), burns, pause: 30 });
  add(13, { burns, pause: 150 });

  if (brief) add(20);
  else {
    add(17);
    add(24, { left: text('unsure'), right: '1', bold, pause: 40 });
    add(22, { left: text('unsureWhat'), pause: 40 });
    add(28, { rule, pause: 60 });
    if (!short) {
      add(23, { left: text('changed'), right: `${ADDED} ${REMOVED}`, pause: 40 });
      add(28, { rule, pause: 50 });
    }
    add(21, { left: text('writtenBy1'), size: 13, pause: 30 });
    add(21, { left: text('writtenBy2'), size: 13, pause: 30 });
    add(short ? 22 : 34);
  }

  const burning = lines.filter((line) => line.burns);
  const last = burning.at(-1)!;
  const burnFoot = last.top + last.height;
  return { lines, width: narrow ? 312 : 392, length, restsAt: brief ? saidWhat : burnFoot, burnTop: burning[0]!.top, burnFoot };
}
