/**
 * The 32px faces of the four working states as data: what each changes on the resting small face.
 * `author-moru-small-faces.mjs` stamps them on `poses/moru-compact-portrait.png`. At 32px Moru has
 * no room for a posed body, so each state owns one thing the others lack: something held, a raised
 * flipper, or the eyes.
 */

/** One 32px cell pixel per character. `#` outline, `s` stone, `.` ivory, `i` indigo, `m` muted indigo; a space keeps what is there. */
const NO_EYES = { x: 11, y: 14, rows: ['ss      ss', 'ss      ss', 'ss      ss'] };
const OPEN_MOUTH = { x: 15, y: 19, rows: ['##', '##'] };

export const SMALL_FACES = {
  /** Eyes down on a laptop. */
  working: [
    NO_EYES,
    { x: 12, y: 15, rows: ['##      ##', '##      ##', '##      ##'] },
    { x: 22, y: 17, rows: ['..'] },
    { x: 15, y: 19, rows: [
      ' ##########',
      ' #mmmmmmm# ',
      ' #m....mm# ',
      '#mmmmmmm#  ',
      '#m...mmm#  ',
      '#mmmmmmm#  ',
      '#########  ',
    ] },
  ],
  /** One flipper up and the mouth open: it has something to ask. */
  waiting: [
    OPEN_MOUTH,
    { x: 22, y: 6, rows: [
      '  ####  ',
      ' #iiii# ',
      ' #iiiii#',
      ' #iiiii#',
      ' #iiiii#',
      ' #miii# ',
      '#miii#  ',
      '#mmi#   ',
      ' ###    ',
    ] },
    { x: 19, y: 22, rows: ['   ....#', ' ......#', '......# ', '######  '] },
  ],
  /** Pleased eyes over a letter. */
  done: [
    NO_EYES,
    { x: 10, y: 14, rows: [' ##      ## ', '#  #    #  #'] },
    { x: 10, y: 18, rows: ['.'] },
    { x: 11, y: 19, rows: [
      '##########',
      '#........#',
      '##......##',
      '#.##..##.#',
      '#...##...#',
      '#........#',
      '##########',
    ] },
  ],
  /** Crossed eyes. */
  failed: [
    NO_EYES,
    { x: 10, y: 13, rows: ['#  #    #  #', ' ##      ## ', ' ##      ## ', '#  #    #  #'] },
    OPEN_MOUTH,
  ],
};
