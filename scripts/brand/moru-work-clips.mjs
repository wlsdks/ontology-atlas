/**
 * The work-status clips as data: the eye, flipper and prop drawings typed as pixel maps, and each
 * clip as timed keys. `author-moru-work-clips.mjs` poses the neutral Moru through them.
 *
 * A key is `{ at, pose, shapes, ease }`: the pose index it lands on, the numbers that differ from
 * rest there, and the drawings shown from that pose on. Distances are work pixels on the 256px grid.
 */

/** The same keys starting `by` poses later, to repeat a phrase within a clip. */
const later = (keys, by) => keys.map(key => ({ ...key, at: key.at + by }));

/** Closed and narrowed eyes, one work pixel per character; `drop` is how far below the open eye's centre each sits. */
const EYES = {
  half: { drop: 4, rows: [
    '#########',
    '#########',
    '#########',
    '#########',
    '#########',
    '#########',
    '#########',
    '#########',
    ' ####### ',
    '  #####  ',
  ] },
  squint: { drop: 6, rows: [
    '##############',
    '##############',
    '##############',
    '##############',
    '##############',
    '##############',
  ] },
  asleep: { drop: 9, rows: [
    '###             ###',
    '###             ###',
    ' #####       ##### ',
    ' ################# ',
    '  ###############  ',
    '   #############   ',
    '    ###########    ',
  ] },
  crossed: { drop: 0, rows: [
    '#####     #####',
    '#####     #####',
    '#####     #####',
    ' #####   ##### ',
    '  ########### ',
    '   #########  ',
    '    #######   ',
    '    #######   ',
    '   #########  ',
    '  ########### ',
    ' #####   ##### ',
    '#####     #####',
    '#####     #####',
    '#####     #####',
  ] },
  happy: { drop: 3, rows: [
    '    ###########    ',
    '   #############   ',
    '  ###############  ',
    ' ################# ',
    ' #####       ##### ',
    '###             ###',
    '###             ###',
  ] },
};

/** Brows, one work pixel per character: the one over the eye at the tail's side, mirrored for the other; `above` is how far over the open eye's centre it sits. */
const BROWS = {
  cross: { above: 17, rows: [
    '####            ',
    '######          ',
    '########        ',
    '##########      ',
    '  ##########    ',
    '    ##########  ',
    '      ##########',
    '        ########',
    '          ######',
    '            ####',
  ] },
  sad: { above: 20, rows: [
    '          ####',
    '        ######',
    '      ########',
    '    ########  ',
    '  ########    ',
    '########      ',
    '######        ',
    '####          ',
  ] },
};

/** A small open mouth under the nose, one work pixel per character. */
const MOUTHS = {
  open: [
    '  #####  ',
    ' ####### ',
    '#########',
    '#########',
    '#########',
    '#########',
    '#########',
    '#########',
    '#########',
    ' ####### ',
    '  #####  ',
  ],
  sorry: [
    '    #####    ',
    '  #########  ',
    ' ########### ',
    '#####   #####',
    '####     ####',
    '####     ####',
  ],
};

/** A flipper off the floor, one drawn pixel per character: round, shaded low on the tail side as the catalogue's is. */
const PAW = [
  '  iiii ',
  ' iiiiii',
  'miiiiii',
  'mmiiiii',
  ' mmiii ',
];

/** A flipper that raps on the glass of the screen: nearer to the viewer, so larger, and flattened where it hits. */
const RAP = [
  '  iiiii  ',
  ' iiiiiii ',
  'iiiiiiiii',
  'iiiiiiiii',
  'miiiiiiii',
  'mmiiiiiii',
  ' mmmiiii ',
  '  mmmii  ',
];
/** A flipper swept back along the flank, one drawn pixel per character: its root is forward and high, its tip trails low toward the tail. */
const SWEPT = [
  '   iiii',
  ' iiiiii',
  'miiiii ',
  'mmii   ',
];
/** A flipper with nothing under it, one drawn pixel per character: narrow at the shoulder, round at the tip. */
const HUNG = [
  ' iii ',
  ' iii ',
  'iiiii',
  'miiii',
  'mmiii',
  ' mmi ',
];

/** The room's crate: a pale lid, the session's band and a deep base, so it never reads as part of the stone head it rides on. */
const CRATE = [
  '.........',
  '.........',
  '.........',
  'iiiiiiiii',
  'iiiiiiiii',
  'mmmmmmmmm',
  'mmmmmmmmm',
  'mmmmmmmmm',
];

/** The laptop of the catalogue's laptop scene: a slanted dark panel with three pale lines. */
const LAPTOP = [
  '  mmmmmmmmm',
  '  mmmmmmmmm',
  '  m.....mmm',
  ' mmmmmmmmm ',
  ' mm....mmm ',
  ' mmmmmmmmm ',
  'mm.....mm  ',
  'mmmmmmmmm  ',
  'mmmmmmmmm  ',
];

const SNORE = {
  small: ['zzzz', '  z ', ' z  ', 'zzzz'],
  large: ['zzzzz', '   z ', '  z  ', ' z   ', 'zzzzz'],
};
const SPARK = {
  small: [' # ', '###', ' # '],
  large: ['  #  ', '  #  ', '#####', '  #  ', '  #  '],
};
/** A breath let out. */
const PUFF = {
  small: [' # ', '###', ' # '],
  large: [' ## ', '####', '####', ' ## '],
};
/** A tear as it wells up, and as it rolls. */
const TEAR = {
  small: [' ## ', '####', '####', ' ## '],
  large: ['   #   ', '  ###  ', '  ###  ', ' ##### ', '#######', '#######', '#######', ' ##### '],
};
const HEART = {
  small: ['## ##', '#####', ' ### ', '  #  '],
  large: [' ## ## ', '#..####', '#.#####', ' ##### ', '  ###  ', '   #   '],
};
/** Short strokes round a flipper as it hits the glass, one at each corner. */
const HIT = [
  '#           #',
  ' #         # ',
  '  #       #  ',
  '             ',
  '             ',
  '             ',
  '             ',
  '             ',
  '             ',
  '             ',
  '  #       #  ',
  ' #         # ',
  '#           #',
];
/** The ball, and the ball a quarter turned. */
const BALL = {
  first: ['  iiii  ', ' iiii.. ', 'iiii....', 'iii...ii', 'ii...iii', '....iiii', ' ..iiii ', '  iiii  '],
  second: ['  iiii  ', ' ..iiii ', '....iiii', 'ii...iii', 'iii...ii', 'iiii....', ' iiii.. ', '  iiii  '],
};
/** The fish Moru conjures up: on its way up, over his head and down. */
const FISH = {
  up: ['  ii  ', ' iiii ', ' ikii ', 'iiiii.', 'iiiii.', ' iii. ', ' iii. ', '  ii  ', ' mmmm ', 'mm  mm'],
  over: ['  iiiii  m', ' iiiiiiimm', 'ikiiiiiim ', 'iiiiiiiim ', ' .....iimm', '  ....   m'],
  down: ['mm  mm', ' mmmm ', '  ii  ', ' iii. ', ' iii. ', 'iiiii.', 'iiiii.', ' ikii ', ' iiii ', '  ii  '],
};
/** A small box of the ones that weigh on him or wall him in. */
const BOX = ['.......', '.......', 'iiiiiii', 'mmmmmmm', 'mmmmmmm'];
/** A battery with one to four parts full; the empty ones are pale. */
const BATTERY = Object.fromEntries([0, 1, 2, 3, 4].map(full => {
  const parts = [0, 1, 2, 3].map(part => (part < full ? 'ii' : '..')).join('.');
  return [`full${full}`, ['............ ', `.${parts}.`, `.${parts}.m`, `.${parts}.m`, `.${parts}.`, '............ ']];
}));
const GEAR = {
  first: ['   ii   ', ' iiiiii ', ' iiiiii ', 'iii..iii', 'iii..iii', ' iiiiii ', ' iiiiii ', '   ii   '],
  second: ['ii    ii', 'iiiiiiii', ' iiiiii ', ' ii..ii ', ' ii..ii ', ' iiiiii ', 'iiiiiiii', 'ii    ii'],
};
/** The two halves of a gear that broke. */
const GEAR_BROKEN = {
  left: ['  ii', ' iii', 'ii  ', 'iii.', 'ii. ', ' iii', '  i '],
  right: ['ii  ', ' iii', 'iiii', '.ii ', ' iii', 'iii ', ' i  '],
};
const ENVELOPE = ['...........', '.m.......m.', '..m.....m..', '...m.i.m...', '....iii....', '.....i.....', '...........'];
/** A sheet that asks: two lines and a box nobody ticked. */
const REQUEST = ['.........', '.iiiiiii.', '.........', '.iiiii...', '.........', '.mmm.....', '.m.m.....', '.mmm.....', '.........'];
const QUESTION = ['  iiii  ', ' iiiiii ', 'iii  iii', 'ii   iii', '    iii ', '   iii  ', '   ii   ', '        ', '   ii   ', '   ii   '];
/** Three concepts and what joins them; the last is the one to look at. */
const LITTLE_MAP = ['iii          ...', 'iiimm      mm...', 'iii  mm  mm  ...', '       ii       ', '      iiii      ', '      iiii      ', '       ii       '];
const LENS = ['  mmmm    ', ' m    m   ', 'm      m  ', 'm      m  ', 'm      m  ', ' m    m   ', '  mmmmm   ', '      mm  ', '       mm '];
/** A lamp that turns under its dome: the bright spot goes from one side to the other. */
const SIREN = {
  left: ['   iiiii   ', '  i..iiii  ', ' i...iiiii ', ' i...iiiii ', ' ii.iiiiii ', '...........', 'mmmmmmmmmmm'],
  right: ['   iiiii   ', '  iiii..i  ', ' iiiii...i ', ' iiiii...i ', ' iiiiii.ii ', '...........', 'mmmmmmmmmmm'],
};
/** The light it throws to one side. */
const BEAM = { left: ['#     ', ' ###  ', '      ', '##### ', '      ', ' ###  ', '#     '], right: ['     #', '  ### ', '      ', ' #####', '      ', '  ### ', '     #'] };
/** A round fan of paper on a stick, straight and leaning to the face. */
const HAND_FAN = {
  up: ['  .....  ', ' ...i... ', '..i.i.i..', '...iii...', '..iiiii..', ' ...i... ', '  .....  ', '    m    ', '    m    ', '    m    '],
  over: ['  ....     ', ' ..i...    ', '...ii.i.   ', '.i.iiii.   ', '...iii...  ', ' ..i.i...  ', '  ......m  ', '         m ', '          m'],
};
/** A block of ice with a lumpy top, wider at its foot: how far each row stands in from the widest one. */
const ICE_IN = [9, 5, 4, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
const ICE_WIDE = 47;
const isIce = (x, y) => y >= 0 && y < ICE_IN.length && x >= ICE_IN[y] && x < ICE_WIDE - ICE_IN[y] && !(y === 0 && x > 21 && x < 27);
/** Behind whoever stands in it: indigo dots make it cold, with strokes of light and a darker foot. */
const ICE_BACK = ICE_IN.map((_, y) => Array.from({ length: ICE_WIDE }, (_, x) => {
  if (!isIce(x, y)) return ' ';
  const isLight = y < 2 || [12, 13, 14, 17, 52, 53, 56].includes(x + y);
  const isShade = y > 22 || x > ICE_WIDE - 6 ? (x + y) % 2 === 0 : x % 2 === 0 && y % 2 === 0;
  return !isLight && isShade ? 'i' : '.';
}).join(''));
/** Its edge and the light on its front, over whoever stands in it. */
const ICE_FRONT = Array.from({ length: ICE_IN.length + 2 }, (_, row) => Array.from({ length: ICE_WIDE + 2 }, (_, column) => {
  const x = column - 1, y = row - 1;
  if (isIce(x, y)) return (x + y === 26 && y > 14 && y < 22) || (x + y === 28 && y > 17 && y < 21) ? '.' : ' ';
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => isIce(x + dx, y + dy)) ? 'k' : ' ';
}).join(''));
const SNOW = { small: [' # ', '###', ' # '], large: ['# # #', ' ### ', '#####', ' ### ', '# # #'] };
const BANG = ['iiii', 'iiii', 'iiii', 'iiii', ' ii ', ' ii ', '    ', '    ', '    ', ' ii ', ' ii '];
/** A broom that leans to one side, and to the other. */
const BROOM = ['        m', '        m', '       m ', '       m ', '      m  ', '      m  ', '     m   ', '     m   ', '    m    ', '   iii   ', '  iiiii  ', ' iiiiii  ', ' iiiiii  '];
const TUNE = {
  small: ['  ## ', '  # #', '  #  ', '  #  ', '###  ', '###  '],
  large: ['  #####', '  #####', '  #   #', '  #   #', '### ###', '### ###'],
};
/** Three strokes over the head when something catches Moru's attention. */
const NOTICE = {
  small: [
    ' #  #  # ',
    '  # # #  ',
  ],
  large: [
    '#    #    #',
    ' #   #   # ',
    '  #  #  #  ',
  ],
};
/** An upright notepad: ivory paper in a muted board, so it reads against the ivory belly it is held before. */
const NOTEPAD = [
  'mmmmmm',
  'm....m',
  'm....m',
  'm....m',
  'm....m',
  'm....m',
  'm....m',
  'mmmmmm',
];
/** One jotted line on the notepad's paper. */
const JOTTED = ['iiii'];
/** Two sheets of one account told twice: the second has a shorter line and a block where the first has a line. */
const SHEETS = {
  first: [
    '......',
    '.iiii.',
    '......',
    '.iiii.',
    '......',
    '.iii..',
    '......',
  ],
  second: [
    '......',
    '.iiii.',
    '......',
    '.ii...',
    '......',
    '.mmm..',
    '......',
  ],
};
/** A pin board with one note already on it, and the note Moru pins: ivory with an indigo pin. */
const PIN_BOARD = [
  'mmmmmmmmm',
  'mmmmm...m',
  'mmmmm...m',
  'mmmmm...m',
  'mmmmmmmmm',
  'mmmmmmmmm',
  'mmmmmmmmm',
  'mmmmmmmmm',
  'mmmmmmmmm',
];
const NOTE = ['.i.', '...', '...'];
/** A small board of two boxes joined by a line, the shape of a relation and nothing more. */
const BOXES_BOARD = [
  '.........',
  '.iii.....',
  '.iii.....',
  '.iii.....',
  '..m......',
  '..mmmm...',
  '.....m...',
  '....iii..',
  '....iii..',
  '....iii..',
  '.........',
];
const KNOB = [' ii ', 'iiii', 'iiii', ' ii '];
const PLATE = ['sssssssss'];

/** Work pixels in one square of a prop, so a prop keeps whole pixels at 128px and at 64px. */
const UNIT = 4;
/** Work pixels of outline round a prop: as thick as Moru's own. */
const RING = 5;

function art({ pixelMap, stamp, snap, rig, INK, MUTED, INDIGO, STONE, IVORY }) {
  const maps = (drawings, key, unit, ring) => Object.fromEntries(Object.entries(drawings).map(([name, rows]) => [name, pixelMap(rows, key, unit, ring)]));
  /** A floor lever on a square sheet: a plate, a bare pole two squares thick whose top leans `tilt` squares, and a knob on it, beside Moru's eyes and clear of them. */
  const lever = tilt => {
    const side = 64, pole = 7, mid = side / 2 - UNIT, data = new Uint8Array(side * side);
    const plate = pixelMap(PLATE, { s: STONE }, UNIT, RING), knob = pixelMap(KNOB, { i: INDIGO }, UNIT, RING), piece = pixelMap(['ii'], { i: INDIGO }, UNIT);
    const poleTop = side - plate.h - pole * UNIT, at = row => mid + UNIT * Math.round(tilt * (pole - row) / pole);
    for (let row = 0; row < pole; row++) stamp(data, side, piece, at(row), poleTop + row * UNIT);
    stamp(data, side, plate, side / 2 - plate.w / 2, side - plate.h);
    stamp(data, side, knob, at(0) + UNIT - knob.w / 2, poleTop + UNIT - knob.h);
    return { data, w: side, h: side };
  };
  return {
    stamp, snap, rig,
    eyes: Object.fromEntries(Object.entries(EYES).map(([name, eye]) => [name, { ...pixelMap(eye.rows, { '#': INK }, 1), drop: eye.drop }])),
    brows: Object.fromEntries(Object.entries(BROWS).map(([name, { above, rows }]) => [name, [rows, rows.map(row => [...row].reverse().join(''))].map(side => ({ ...pixelMap(side, { '#': INK }, 1), above }))])),
    mouths: maps(MOUTHS, { '#': INK }, 1),
    flippers: maps({ raised: PAW, swept: SWEPT, hung: HUNG, rap: RAP }, { i: INDIGO, m: MUTED }, 5, 5),
    crate: pixelMap(CRATE, { '.': IVORY, i: INDIGO, m: MUTED }, UNIT, RING),
    laptop: pixelMap(LAPTOP, { m: MUTED, '.': IVORY }, UNIT, RING),
    notepad: pixelMap(NOTEPAD, { m: MUTED, '.': IVORY }, UNIT, RING),
    jotted: pixelMap(JOTTED, { i: INDIGO }, UNIT),
    sheets: maps(SHEETS, { '.': IVORY, i: INDIGO, m: MUTED }, UNIT, RING),
    pinBoard: pixelMap(PIN_BOARD, { m: MUTED, '.': IVORY }, UNIT, RING),
    note: pixelMap(NOTE, { '.': IVORY, i: INDIGO }, UNIT, RING),
    boxesBoard: pixelMap(BOXES_BOARD, { '.': IVORY, i: INDIGO, m: MUTED }, UNIT, RING),
    snore: maps(SNORE, { z: INDIGO }, UNIT),
    spark: maps(SPARK, { '#': INDIGO }, UNIT),
    puff: maps(PUFF, { '#': INDIGO }, UNIT),
    tear: maps(TEAR, { '#': INDIGO }, UNIT / 2),
    steam: maps(PUFF, { '#': INDIGO }, UNIT + 2),
    hit: pixelMap(HIT, { '#': INDIGO }, UNIT + 2),
    ball: maps(BALL, { '.': IVORY, i: INDIGO }, UNIT, RING),
    fish: maps(FISH, { '.': IVORY, i: INDIGO, m: MUTED, k: INK }, UNIT, RING),
    box: pixelMap(BOX, { '.': IVORY, i: INDIGO, m: MUTED }, UNIT, RING),
    battery: maps(BATTERY, { '.': IVORY, i: INDIGO, m: MUTED }, UNIT, RING),
    gear: maps(GEAR, { '.': IVORY, i: INDIGO }, UNIT, RING),
    gearBroken: maps(GEAR_BROKEN, { '.': IVORY, i: INDIGO }, UNIT, RING),
    envelope: pixelMap(ENVELOPE, { '.': IVORY, i: INDIGO, m: MUTED }, UNIT, RING),
    request: pixelMap(REQUEST, { '.': IVORY, i: INDIGO, m: MUTED }, UNIT, RING),
    question: pixelMap(QUESTION, { i: INDIGO }, UNIT, RING),
    littleMap: pixelMap(LITTLE_MAP, { '.': IVORY, i: INDIGO, m: MUTED }, UNIT, RING),
    lens: pixelMap(LENS, { m: MUTED }, UNIT, RING),
    siren: maps(SIREN, { '.': IVORY, i: INDIGO, m: MUTED }, UNIT, RING),
    beam: maps(BEAM, { '#': INDIGO }, UNIT),
    handFan: maps(HAND_FAN, { '.': IVORY, i: INDIGO, m: MUTED }, UNIT, RING),
    ice: { back: pixelMap(ICE_BACK, { '.': IVORY, i: INDIGO }, UNIT), front: pixelMap(ICE_FRONT, { '.': IVORY, k: INK }, UNIT) },
    snow: maps(SNOW, { '#': INDIGO }, UNIT),
    bang: pixelMap(BANG, { i: INDIGO }, UNIT, RING),
    broom: maps({ left: BROOM, right: BROOM.map(row => [...row].reverse().join('')) }, { '.': IVORY, i: INDIGO, m: MUTED }, UNIT, RING),
    tune: maps(TUNE, { '#': INDIGO }, UNIT),
    heart: maps(HEART, { '#': INDIGO, '.': IVORY }, UNIT, RING),
    notice: maps(NOTICE, { '#': INDIGO }, UNIT),
    lever,
    slot: squares => pixelMap(['#'.repeat(squares)], { '#': INDIGO }, UNIT),
  };
}

/** A drawing placed by its left and top, in front of Moru unless `behind`, and under the front paws when `underPaws`. */
const placed = (art, sprite, left, top, { behind = false, underPaws = false, only } = {}) => ({ behind, underPaws, draw: (canvas, size) => art.stamp(canvas, size, sprite, art.snap(left), art.snap(top), only) });
/** Where the top of Moru's head is in a pose. */
const crownOf = (pose, { rig }) => ({ x: rig.centre + (rig.crownX - rig.centre) * pose.wide * (1 - pose.bulge) + pose.lean + pose.bend + pose.slide, y: rig.floor - (rig.floor - rig.crown) * pose.tall - pose.lift });

const GLAD = { eyes: 'happy' };
const BLINK = { eyes: 'squint' };
/** Narrowed eyes and an open mouth: the face of an effort. */
const EFFORT = { eyes: 'squint', mouth: 'open' };

const READING = { tall: 1.06, wide: 0.96, lean: 6, faceX: 6 };
const MONITOR_READ = {
  id: 'monitor-read',
  label: 'Monitor read',
  context: 'Work status rooms: reading the room monitor while a session works. Claims no progress.',
  frames: 24,
  durationsMs: [520, 90, 110, 130, 220, 150, 150, 150, 150, 240, 90, 130, 150, 150, 150, 240, 150, 130, 150, 220, 260, 140, 120, 600],
  keys: [
    { at: 1, pose: { tall: 0.96, wide: 1.03, faceY: 2 }, ease: 'out' },
    { at: 3, pose: { tall: 1.08, wide: 0.95, lean: 8, faceX: 6, faceY: -12, gazeX: -2, tail: 8 }, ease: 'out' },
    { at: 4, pose: { ...READING, faceY: -10, gazeX: -2, tail: 2 } },
    { at: 9, pose: { ...READING, faceY: -10, gazeX: 6 }, ease: 'linear' },
    { at: 10, pose: { ...READING, faceY: -9, gazeX: 2 }, shapes: BLINK },
    { at: 11, pose: { ...READING, faceY: -8, gazeX: -2 } },
    { at: 15, pose: { ...READING, faceY: -8, gazeX: 6, tail: 4 }, ease: 'linear' },
    { at: 16, pose: { ...READING, tall: 1.04, wide: 0.97, faceY: -4, gazeX: 4, tail: 8 }, shapes: BLINK },
    { at: 17, pose: { ...READING, tall: 1.02, wide: 0.98, faceY: -2, gazeX: 2, tail: 10 }, shapes: GLAD },
    { at: 18, pose: { ...READING, tall: 1.05, wide: 0.97, faceY: -6, gazeX: 0, tail: 4 }, shapes: GLAD },
    { at: 19, pose: { ...READING, faceY: -8, gazeX: -2 } },
    { at: 21, pose: { ...READING, faceY: -8, gazeX: 4 }, ease: 'linear' },
    { at: 22, pose: { tall: 0.98, wide: 1.02, faceY: 1 } },
  ],
};

const ASLEEP = { tall: 0.84, wide: 1.14, faceY: 12, leftX: -6, rightX: 6, tail: -6 };
const BREATH = { ...ASLEEP, tall: 0.87, wide: 1.11, faceY: 10 };
const NOD_OFF = {
  id: 'nod-off',
  label: 'Nod off',
  context: 'Work status rooms: a room nobody has touched for a while. Moru nods, sleeps and stirs; no work is claimed.',
  frames: 32,
  durationsMs: [600, 160, 180, 200, 240, 90, 160, 320, 200, 220, 240, 260, 320, 300, 300, 300, 300, 300, 300, 300, 300, 300, 300, 300, 300, 300, 320, 180, 160, 150, 160, 600],
  keys: [
    { at: 1, pose: { faceY: 2, tall: 0.99 }, shapes: { eyes: 'half' } },
    { at: 3, pose: { faceY: 6, tall: 0.97, wide: 1.02, lean: 2 }, shapes: { eyes: 'half' } },
    { at: 4, pose: { faceY: 10, tall: 0.95, wide: 1.03, lean: 4 }, shapes: BLINK, ease: 'in' },
    { at: 5, pose: { faceY: -2, tall: 1.03, wide: 0.98, tail: 6 }, shapes: { eyes: 'half' }, ease: 'out' },
    { at: 7, pose: { faceY: 1, tall: 1 }, shapes: { eyes: 'half' } },
    { at: 9, pose: { faceY: 8, tall: 0.95, wide: 1.04, lean: 2 }, shapes: { eyes: 'asleep' } },
    { at: 12, pose: ASLEEP, shapes: { eyes: 'asleep' }, ease: 'out' },
    { at: 15, pose: BREATH, shapes: { eyes: 'asleep' } },
    { at: 18, pose: ASLEEP, shapes: { eyes: 'asleep' } },
    { at: 21, pose: BREATH, shapes: { eyes: 'asleep' } },
    { at: 24, pose: ASLEEP, shapes: { eyes: 'asleep' } },
    { at: 26, pose: BREATH, shapes: { eyes: 'asleep' } },
    { at: 27, pose: { tall: 0.9, wide: 1.08, faceY: 8 }, shapes: BLINK },
    { at: 28, pose: { tall: 0.98, wide: 1.01, faceY: 3 }, shapes: { eyes: 'half' } },
    { at: 29, pose: { tall: 1.04, wide: 0.97, faceY: -2, tail: 6 }, ease: 'out' },
    { at: 30, pose: { tall: 0.99, wide: 1.01, faceY: 1 } },
  ],
  // Two snores rise from the head, each small, then large, then small again before it goes.
  props: [(pose, shapes, index, art) => [13, 20].flatMap(start => {
    const age = index - start;
    if (age < 0 || age > 5) return [];
    return [placed(art, art.snore[age < 2 || age > 4 ? 'small' : 'large'], 204 + age * 4, 90 - age * 8)];
  })],
};

/** One key per pose of a hop: `[lift, tall, bulge]` from the pose `at`, so no pose moves the body further than the catalogue's hop does. */
const hop = (at, arc, base, shapes = {}) => arc.map(([lift, tall, bulge = 0], i) => ({ at: at + i, pose: { ...base, lift, tall, bulge, wide: 1 - (tall - 1) * 0.7, tail: tall > 1 ? 4 + lift / 4 : -2 }, shapes }));

const LEAN_IN = { tall: 1.05, wide: 1.02, faceY: -4 };
const SMALL_HOP = [[4, 1.04, -0.03], [9, 1.04, -0.05], [12, 1.02, -0.06], [9, 1.03, -0.04], [4, 1.04, -0.02], [0, 1]];
const CROUCH = { tall: 0.96, wide: 1.02, bulge: 0.08, faceY: -1 };
const HEADS_UP = {
  id: 'heads-up',
  label: 'Heads up',
  context: 'Work status rooms: a session is waiting for the person. Moru perks up, hops twice and looks out; the permission card keeps its own two poses.',
  frames: 32,
  airborne: true,
  durationsMs: [520, 90, 110, 160, 200, 110, 70, 70, 90, 70, 70, 100, 70, 70, 90, 70, 70, 130, 160, 200, 220, 200, 220, 200, 100, 200, 200, 200, 200, 160, 130, 600],
  keys: [
    { at: 1, pose: { tall: 0.96, wide: 1.03, faceY: 2 }, ease: 'out' },
    { at: 2, pose: { tall: 1.05, wide: 0.97, faceY: -4, tail: 8 }, shapes: { mouth: 'open' } },
    { at: 3, pose: { tall: 1.1, wide: 0.94, faceY: -7, tail: 12 }, shapes: { mouth: 'open' } },
    { at: 4, pose: { tall: 1.06, wide: 0.96, faceY: -5, tail: 6 }, shapes: { mouth: 'open' } },
    { at: 5, pose: { ...CROUCH, tail: -2 } },
    ...hop(6, SMALL_HOP, { faceY: -4 }),
    { at: 12, pose: { ...CROUCH, tail: -4 }, shapes: BLINK },
    ...hop(13, SMALL_HOP, { faceY: -4 }),
    { at: 19, pose: { ...CROUCH, tail: -6 } },
    { at: 20, pose: { ...LEAN_IN, tall: 1.01, tail: 10 } },
    { at: 21, pose: { ...LEAN_IN, tail: 4 } },
    { at: 23, pose: { ...LEAN_IN, gazeX: -3, tail: 8 } },
    { at: 25, pose: { ...LEAN_IN, gazeX: 3, tail: 4 } },
    { at: 26, pose: { ...LEAN_IN, gazeX: 2, tail: 6 }, shapes: BLINK },
    { at: 27, pose: { ...LEAN_IN, tail: 10 } },
    { at: 28, pose: { ...LEAN_IN, tail: 4 } },
    { at: 29, pose: { tall: 1.02, faceY: -2, tail: 6 } },
    { at: 30, pose: { tall: 0.99, wide: 1.01, faceY: 1, tail: 2 } },
  ],
  // The strokes show short, long, then short again before they go.
  props: [(pose, shapes, index, art) => {
    if (index < 2 || index > 4) return [];
    const mark = art.notice[index === 3 ? 'large' : 'small'], crown = crownOf(pose, art);
    return [placed(art, mark, crown.x - mark.w / 2, crown.y - 14 - mark.h)];
  }],
};

/** Both flippers stay at the belly's corners while they flap, flung out and let fall, each drawn whole. */
const FLAP_UP = { leftX: -4, leftY: -4, rightX: 4, rightY: -4 };
const FLAP_DOWN = { leftX: -2, leftY: 0, rightX: 2, rightY: 0 };
const FLAPPING = { ...GLAD, mouth: 'open', left: 'rest', right: 'rest' };
/** Paws brought together along the floor line, as the catalogue claps. */
const CLAP_APART = { leftX: 16, rightX: -16 }, CLAP = { leftX: 28, rightX: -30 };
const CLAPPING = { ...GLAD, left: 'raised', right: 'raised' };
/** Off the floor the chest lifts and the belly draws in; the squash before and after spreads it. */
const CHEER_HOP = [[5, 1.05, -0.03], [13, 1.06, -0.06], [22, 1.06, -0.08], [29, 1.04, -0.1], [33, 1.02, -0.11], [35, 1, -0.12], [33, 1, -0.1], [29, 1.02, -0.08], [22, 1.04, -0.06], [13, 1.06, -0.03], [5, 1.05], [0, 1, 0.04]];
const MERGE_CHEER = {
  id: 'merge-cheer',
  label: 'Merge cheer',
  context: 'Work status rooms: the worktree\'s crate reached main. Requires the observed merge.',
  frames: 32,
  airborne: true,
  durationsMs: [420, 130, 200, 100, 120, 80, 60, 60, 60, 70, 80, 90, 80, 70, 60, 60, 60, 70, 110, 100, 100, 100, 90, 110, 90, 110, 90, 160, 180, 150, 130, 600],
  keys: [
    { at: 1, pose: { faceX: 4, gazeX: 2, lean: 3 }, ease: 'out' },
    { at: 2, pose: { faceX: 6, gazeX: 4, lean: 6, tall: 1.03, wide: 0.98, tail: 4 } },
    { at: 3, pose: { faceX: 4, gazeX: 2, tall: 0.95, wide: 1.04, faceY: 1 } },
    { at: 4, pose: { tall: 0.9, wide: 1.05, bulge: 0.12, faceY: 3, leftX: -6, rightX: 6, tail: -4 }, shapes: BLINK },
    { at: 5, pose: { tall: 1, faceY: -2, tail: 2 }, shapes: { mouth: 'open' } },
    ...hop(6, CHEER_HOP, { faceY: -5 }, FLAPPING).map((key, i) => ({ ...key, pose: { ...key.pose, ...(i === 11 ? {} : i % 2 ? FLAP_UP : FLAP_DOWN) } })),
    { at: 18, pose: { tall: 0.92, wide: 1.04, bulge: 0.12, faceY: 3, leftX: -6, rightX: 6, tail: -6 }, shapes: GLAD },
    { at: 19, pose: { tall: 1.03, wide: 0.98, faceY: -2, tail: 12 }, shapes: GLAD },
    { at: 20, pose: { ...CLAP_APART, tail: 6 }, shapes: CLAPPING },
    { at: 21, pose: { ...CLAP, tall: 0.99, wide: 1.01, tail: 2 }, shapes: CLAPPING },
    { at: 22, pose: { ...CLAP_APART, tall: 1.02, wide: 0.99, tail: 8 }, shapes: CLAPPING },
    { at: 23, pose: { ...CLAP, tall: 0.99, wide: 1.01, tail: 2 }, shapes: CLAPPING },
    { at: 24, pose: { ...CLAP_APART, tall: 1.02, wide: 0.99, tail: 8 }, shapes: CLAPPING },
    { at: 25, pose: { ...CLAP, tall: 0.99, wide: 1.01, tail: 2 }, shapes: CLAPPING },
    { at: 26, pose: { leftX: 6, rightX: -6, tall: 1.01, tail: 4 }, shapes: CLAPPING },
    { at: 27, pose: { tall: 1.01 }, shapes: GLAD },
    { at: 28, pose: { faceY: 3, tall: 0.97, wide: 1.02, tail: 6 }, shapes: GLAD },
    { at: 29, pose: { tall: 1.01, tail: 2 }, shapes: { eyes: 'half' } },
    { at: 30, pose: { tall: 0.99, wide: 1.01 } },
  ],
  // A spark each side of the jump: small as it nears the top, large there, small before it goes.
  props: [(pose, shapes, index, art) => {
    const age = index - 9;
    if (age < 0 || age > 4) return [];
    const size = age === 0 || age === 4 ? 'small' : 'large', spark = art.spark[size], inset = size === 'small' ? 4 : 0;
    return [placed(art, spark, 44 + inset - age * 2, 62 + inset - age * 2), placed(art, spark, 220 + inset + age * 2, 56 + inset - age * 2)];
  }],
};

const REACH = { tall: 0.92, wide: 1.08, lean: 8, faceX: 6, faceY: 2, leftX: 6, rightX: 14, tail: -8 };
const GALUMPH_PHRASE = [
  { at: 1, pose: { tall: 0.95, wide: 1.04, faceY: 1, tail: -2 }, ease: 'out' },
  { at: 3, pose: REACH, ease: 'out' },
  { at: 4, pose: { ...REACH, tall: 0.94, wide: 1.06, lean: 6 } },
  { at: 6, pose: { tall: 1.05, wide: 0.97, lean: -3, faceX: 2, faceY: -4, leftX: -2, rightX: -4, tail: 14 } },
  { at: 8, pose: { tall: 0.96, wide: 1.04, faceY: 2, tail: -4 }, ease: 'in' },
  { at: 10, pose: { tail: 2 } },
];
const GALUMPH = {
  id: 'galumph',
  travel: true,
  label: 'Galumph',
  context: 'Work status rooms: moving along the floor to the right when a room is entered, left or changes size. The room moves the cell; the clip moves only the body.',
  frames: 24,
  // The loop closes without a hold, so the body never stands still while the room carries the cell on.
  durationsMs: [110, 90, 110, 130, 150, 110, 120, 110, 110, 130, 130, 140, 90, 110, 130, 150, 110, 120, 110, 110, 130, 130, 140, 110],
  keys: [...GALUMPH_PHRASE, ...later(GALUMPH_PHRASE, 11).map(key => key.at === 18 ? { ...key, shapes: BLINK } : key), { at: 22, pose: {} }],
};

/** A pose drawn facing left: the turn squeezes the body, flips it, and lets it widen again. */
const turned = keys => keys.map(key => ({ ...key, shapes: { ...key.shapes, mirror: true } }));
const TURN_PHRASE = [
  { at: 2, pose: REACH, ease: 'out' },
  { at: 3, pose: { ...REACH, tall: 0.94, wide: 1.06, lean: 6 } },
  { at: 5, pose: { tall: 1.05, wide: 0.97, lean: -3, faceX: 2, faceY: -4, leftX: -2, rightX: -4, tail: 14 } },
  { at: 6, pose: { tall: 0.96, wide: 1.04, faceY: 2, tail: -4 }, ease: 'in' },
];
const SQUEEZED = { tall: 1.02, wide: 0.88, faceX: -10, tail: 8 };
/** Facing the viewer between the two sides: the tail is behind and the face sits in the middle of the body. */
const FRONT = { pose: { tall: 1.03, wide: 0.82, slide: -19, faceX: -20 }, shapes: { front: true } };
const TURNED_REST = { tall: 0.98, wide: 0.96, slide: -4, tail: 2 };
const GALUMPH_LEFT = {
  id: 'galumph-left',
  travel: true,
  label: 'Galumph left',
  context: 'Work status rooms: moving along the floor to the left. Moru turns round through a pose facing the viewer, galumphs and turns back; poses 5 to 18 are the travel and loop on their own.',
  frames: 24,
  durationsMs: [110, 100, 90, 90, 90, 110, 130, 130, 150, 110, 120, 110, 130, 130, 150, 110, 120, 110, 110, 90, 90, 90, 100, 110],
  keys: [
    { at: 1, pose: { tall: 0.99, wide: 0.93, slide: -4, faceX: -4, tail: 4 } },
    { at: 2, pose: { ...SQUEEZED, slide: -11 } },
    { at: 3, ...FRONT },
    ...turned([
      { at: 4, pose: { ...SQUEEZED, slide: -11 } },
      { at: 5, pose: TURNED_REST },
      ...later(TURN_PHRASE, 5),
      ...later(TURN_PHRASE, 11),
      { at: 18, pose: TURNED_REST },
      { at: 19, pose: { ...SQUEEZED, slide: -11 } },
    ]),
    { at: 20, ...FRONT },
    { at: 21, pose: { ...SQUEEZED, slide: -11 } },
    { at: 22, pose: { tall: 0.99, wide: 0.93, slide: -4, faceX: -4, tail: 2 } },
  ],
};

const LOOK_UP = { faceX: 6, faceY: -8, gazeX: 3, lean: 6, tall: 1.04, wide: 0.97 };
const LOOK_LEFT = { faceX: -10, gazeX: -4, lean: -6, tall: 1.03, wide: 0.98 };
const SETTLE_HOP = [[5, 1.05, -0.03], [13, 1.05, -0.06], [19, 1.02, -0.08], [20, 1, -0.08], [17, 1.02, -0.06], [10, 1.04, -0.03], [3, 1.04], [0, 1, 0.04]];
const SETTLE_IN = {
  id: 'settle-in',
  label: 'Settle in',
  context: 'Work status rooms: arriving in a new room. Moru looks round, hops once and settles; no work is claimed.',
  frames: 32,
  airborne: true,
  durationsMs: [360, 130, 150, 240, 150, 170, 110, 160, 100, 120, 80, 60, 70, 80, 90, 80, 70, 60, 80, 110, 110, 120, 140, 130, 130, 130, 130, 180, 180, 160, 130, 600],
  keys: [
    { at: 1, pose: { faceX: -6, gazeX: -3, lean: -3 }, ease: 'out' },
    { at: 2, pose: { ...LOOK_LEFT, tail: 6 } },
    { at: 3, pose: { ...LOOK_LEFT, tail: 2 } },
    { at: 5, pose: { ...LOOK_UP, tail: 2 } },
    { at: 6, pose: { ...LOOK_UP, tail: 8 }, shapes: BLINK },
    { at: 7, pose: { ...LOOK_UP, tail: 6 } },
    { at: 8, pose: { tall: 0.95, wide: 1.04, faceY: 1 } },
    { at: 9, pose: { tall: 0.92, wide: 1.04, bulge: 0.1, faceY: 3, tail: -4 } },
    { at: 10, pose: { tall: 1, faceY: -1, tail: 2 } },
    ...hop(11, SETTLE_HOP, { faceY: -3 }, GLAD),
    { at: 19, pose: { tall: 0.93, wide: 1.04, bulge: 0.1, faceY: 4, leftX: -6, rightX: 6, tail: -6 }, shapes: GLAD },
    { at: 20, pose: { tall: 1.03, wide: 0.98, faceY: -2, tail: 6 }, shapes: GLAD },
    { at: 21, pose: { tall: 0.98, wide: 1.02, faceY: 1, tail: -2 }, shapes: GLAD },
    { at: 22, pose: { tall: 1.01 }, shapes: GLAD },
    { at: 23, pose: { leftY: -6, tail: 6 }, shapes: { ...GLAD, left: 'rest' } },
    { at: 24, pose: { rightY: -6, tail: 2 }, shapes: { ...GLAD, right: 'rest' } },
    { at: 25, pose: { leftY: -6, tail: 6 }, shapes: { ...GLAD, left: 'rest' } },
    { at: 26, pose: { rightY: -6, tail: 2 }, shapes: { ...GLAD, right: 'rest' } },
    { at: 27, pose: { faceY: 3, tall: 0.97, wide: 1.02, tail: 6 }, shapes: GLAD },
    { at: 28, pose: { tall: 1.01, tail: 2 }, shapes: { eyes: 'half' } },
    { at: 29, pose: { tail: 6 } },
    { at: 30, pose: { tall: 0.99, wide: 1.01 } },
  ],
};

/** The slump of a sigh: the belly spreads on the floor and the head sinks forward into it. */
const SLUMP = { tall: 0.93, wide: 1.03, bulge: 0.1, bend: 4, cant: 3, faceY: 6, tail: -8, leftX: -4, rightX: 4 };
const LOOK_RIGHT = { faceX: 8, gazeX: 4, lean: 6, tall: 1.05, wide: 0.97 };
const SIGH = {
  id: 'sigh',
  label: 'Sigh',
  context: 'Work status rooms: a room that is stuck or left with nobody working. Moru looks for someone and sighs; it reports no error.',
  frames: 24,
  durationsMs: [420, 130, 150, 240, 100, 200, 150, 170, 260, 100, 180, 200, 260, 150, 150, 160, 220, 300, 300, 260, 180, 160, 140, 600],
  keys: [
    { at: 1, pose: { faceX: -6, gazeX: -3, lean: -3, tall: 1.02, wide: 0.99 }, ease: 'out' },
    { at: 3, pose: { ...LOOK_LEFT, tall: 1.05, wide: 0.97, tail: 6 } },
    { at: 4, pose: { ...LOOK_LEFT, tall: 1.05, wide: 0.97, gazeX: -2, tail: 2 }, shapes: BLINK },
    { at: 5, pose: { ...LOOK_LEFT, tall: 1.05, wide: 0.97, tail: 4 } },
    { at: 8, pose: { ...LOOK_RIGHT, tail: 8 } },
    { at: 9, pose: { ...LOOK_RIGHT, gazeX: 2, tail: 4 }, shapes: BLINK },
    { at: 10, pose: { ...LOOK_RIGHT, tail: 4 } },
    { at: 11, pose: { faceY: -2, tall: 1.03, wide: 0.98, tail: 4 } },
    { at: 12, pose: { faceY: -4, tall: 1.06, wide: 0.96, bulge: -0.04, tail: 8 } },
    { at: 13, pose: { faceY: -3, tall: 1.05, wide: 0.97, bulge: -0.02, tail: 6 }, shapes: { eyes: 'half', mouth: 'open' } },
    { at: 17, pose: SLUMP, shapes: { eyes: 'half' }, ease: 'linear' },
    { at: 18, pose: { ...SLUMP, tail: -12 }, shapes: { eyes: 'half' } },
    { at: 19, pose: { ...SLUMP, tail: -8 }, shapes: BLINK },
    { at: 20, pose: { tall: 0.96, wide: 1.02, bulge: 0.05, bend: 2, cant: 1, faceY: 3, tail: -2 }, shapes: { eyes: 'half' } },
    { at: 21, pose: { tall: 0.99, tail: 4 } },
    { at: 22, pose: { tail: 2 } },
  ],
  // The breath leaves beside the cheek at the height of the mouth and rises clear of the body: small, large, large, then small before it goes.
  props: [(pose, shapes, index, art) => {
    const age = index - 14;
    if (age < 0 || age > 3) return [];
    const puff = art.puff[age === 0 || age === 3 ? 'small' : 'large'];
    return [placed(art, puff, [232, 230, 232, 236][age], 152 - age * 12)];
  }],
};

/** The floor slot a prop sinks through or rises from: its centre and its widest, in squares. */
const CRATE_SLOT = { centre: 226, squares: 12 }, LEVER_SLOT = { centre: 226, squares: 11 };
const slotOf = (slot, pose, art) => {
  const squares = Math.round(pose.slot * slot.squares);
  return squares > 0 ? [placed(art, art.slot(squares), slot.centre - squares * UNIT / 2, art.rig.ground - UNIT)] : [];
};
/** A prop shows only above the slot it passes through. */
const aboveSlot = art => (x, y) => y < art.rig.ground - UNIT;
/** The crate carried on the head: its lower outline lies on the head's. */
const onHead = (pose, art) => { const crown = crownOf(pose, art); return [crown.x - art.crate.w / 2, crown.y - art.crate.h]; };

/** Looking down at the slot beside it, the near flipper drawn back out of the crate's way. */
const BESIDE = { faceX: 6, faceY: 3, gazeX: 3, slot: 1, rightX: -18 };
/** The crate standing on its slot, beside Moru's near flank. */
const ON_SLOT = { crateX: 204, crateY: 154 };
/** The crate's weight on the head: the belly spreads on the floor under it. */
const LOADED = { tall: 0.92, wide: 1.03, bulge: 0.12, faceY: 4, slot: 1 };
const RISING = { crate: 'rising' }, HELD = { crate: 'held' }, CARRIED = { crate: 'carried' }, SINKING = { crate: 'sinking' };
const CRATE_SEND = {
  id: 'crate-send',
  label: 'Crate send',
  context: 'Work status rooms: a commit was observed. A crate comes up through the floor; Moru heaves it onto its head, tips it back and pats it down toward the belt. It claims nothing about the commit\'s content.',
  frames: 32,
  durationsMs: [420, 120, 120, 110, 110, 130, 150, 90, 90, 90, 90, 160, 180, 110, 110, 110, 200, 130, 110, 80, 80, 80, 140, 110, 160, 100, 100, 110, 130, 180, 140, 600],
  rest: { crateX: 204, crateY: 198, slot: 0 },
  keys: [
    { at: 1, pose: { tall: 0.98, wide: 1.01, faceX: 4, faceY: 2, gazeX: 2, slot: 0.4, rightX: -8 }, ease: 'out' },
    { at: 2, pose: { ...BESIDE, tail: 4 } },
    { at: 3, pose: { ...BESIDE, crateY: 184, bend: -2 }, shapes: RISING },
    { at: 4, pose: { ...BESIDE, crateY: 168, bend: -3, rightX: -14, rightY: -8, tail: 6 }, shapes: RISING },
    { at: 5, pose: { ...BESIDE, ...ON_SLOT, bend: -2, tall: 1.01, rightX: -6, rightY: -22, tail: 2 }, shapes: { ...RISING, ...BLINK } },
    { at: 6, pose: { ...BESIDE, ...ON_SLOT, bend: 1, cant: 1, rightX: 16, rightY: -46, tail: -2 }, shapes: HELD },
    { at: 7, pose: { faceX: 4, gazeX: 2, gazeY: -2, slot: 1, bend: 2, tall: 1.01, crateX: 206, crateY: 122, rightX: 14, rightY: -52, tail: 6 }, shapes: { ...HELD, ...EFFORT } },
    { at: 8, pose: { faceX: 2, faceY: -2, gazeY: -2, slot: 1, tall: 1.02, bulge: -0.03, crateX: 206, crateY: 88, rightX: 10, rightY: -40, tail: 10 }, shapes: { ...HELD, ...EFFORT } },
    { at: 9, pose: { faceY: -3, gazeY: -2, slot: 1, tall: 1.01, crateX: 194, crateY: 58, rightX: 4, rightY: -24, tail: 8 }, shapes: { ...HELD, ...EFFORT } },
    { at: 10, pose: { faceY: -1, slot: 1, tall: 0.98, wide: 1.01, bulge: 0.04, crateX: 166, crateY: 44, rightY: -8, tail: 2 }, shapes: { ...HELD, ...EFFORT } },
    { at: 11, pose: { ...LOADED, tall: 0.95, bulge: 0.08, tail: -4 }, shapes: { ...CARRIED, ...EFFORT } },
    { at: 12, pose: { ...LOADED, leftX: -4, rightX: 4, tail: -8 }, shapes: { ...CARRIED, ...BLINK } },
    { at: 13, pose: { tall: 0.95, wide: 1.02, bulge: 0.08, faceY: 2, slot: 1, tail: -2 }, shapes: { ...CARRIED, ...EFFORT } },
    { at: 14, pose: { tall: 0.98, bulge: 0.04, faceY: -1, slot: 1, tail: 6 }, shapes: { ...CARRIED, ...EFFORT } },
    { at: 15, pose: { tall: 1.01, faceY: -3, slot: 1, tail: 12 }, shapes: CARRIED },
    { at: 16, pose: { tall: 1.04, wide: 0.98, bulge: -0.04, faceY: -5, slot: 1, tail: 8 }, shapes: { ...CARRIED, ...GLAD } },
    { at: 17, pose: { tall: 1.03, wide: 0.98, bulge: -0.02, bend: -4, cant: -1.5, faceX: 4, faceY: -3, gazeX: 3, slot: 1, tail: 2 }, shapes: CARRIED },
    { at: 18, pose: { tall: 1.01, bend: 0, faceX: 6, gazeX: 4, slot: 1, tail: 8 }, shapes: { ...CARRIED, ...EFFORT } },
    { at: 19, pose: { tall: 0.99, bend: 4, cant: 2, faceX: 6, faceY: 2, gazeX: 4, slot: 1, tail: 12, crateX: 164, crateY: 48 }, shapes: { ...HELD, ...EFFORT } },
    { at: 20, pose: { tall: 0.98, bend: 6, cant: 3, bulge: 0.03, faceX: 6, faceY: 2, gazeX: 4, slot: 1, rightX: -8, tail: 8, crateX: 196, crateY: 62 }, shapes: HELD },
    { at: 21, pose: { ...BESIDE, bend: 4, cant: 2, tail: 4, crateX: 206, crateY: 106 }, shapes: HELD },
    { at: 22, pose: { ...BESIDE, ...ON_SLOT, bend: 2, tall: 0.98, bulge: 0.04, tail: -4 }, shapes: { ...HELD, ...BLINK } },
    { at: 23, pose: { ...BESIDE, ...ON_SLOT, rightX: 16, rightY: -54, tail: 4 }, shapes: HELD },
    { at: 24, pose: { ...BESIDE, ...ON_SLOT, rightX: 16, rightY: -46, tall: 0.99, tail: 0 }, shapes: HELD },
    { at: 25, pose: { ...BESIDE, crateY: 168, rightX: 16, rightY: -34 }, shapes: SINKING },
    { at: 26, pose: { ...BESIDE, crateY: 182, rightX: 12, rightY: -24 }, shapes: SINKING },
    { at: 27, pose: { ...BESIDE, crateY: 198, rightX: 6, rightY: -14 }, shapes: SINKING },
    { at: 28, pose: { faceX: 4, slot: 0.5, rightX: 2, rightY: -6, tall: 1.01, tail: 10 }, shapes: GLAD },
    { at: 29, pose: { faceY: 3, tall: 0.98, wide: 1.01, tail: 2 }, shapes: GLAD },
    { at: 30, pose: { tail: 4 }, shapes: { eyes: 'half' } },
  ],
  props: [
    (pose, shapes, index, art) => {
      if (!shapes.crate) return [];
      const [left, top] = shapes.crate === 'carried' ? onHead(pose, art) : [pose.crateX, pose.crateY];
      return [placed(art, art.crate, left, top, { behind: shapes.crate === 'carried', only: shapes.crate === 'rising' || shapes.crate === 'sinking' ? aboveSlot(art) : undefined })];
    },
    (pose, shapes, index, art) => slotOf(CRATE_SLOT, pose, art),
  ],
};

/** The lever's tilts, in squares its knob leans from upright: toward Moru, then thrown toward main. */
const TILT = { back: -2, thrown: 2 };
/** Looking down at the lever, the near flipper drawn back off its plate. */
const AT_LEVER = { faceX: 6, faceY: 2, gazeX: 3, slot: 1, rise: 1, rightX: -14 };
/** The right flipper gripping the pole under the knob at a tilt, from its place on the floor, so the knob shows above it. */
const onKnob = tilt => ({ rightX: 2 + UNIT * tilt, rightY: -18 });
const THROWN = { ...AT_LEVER, tilt: TILT.thrown };
/** The weight thrown after the lever: the head goes with it and tips, and the belly stays on the floor. */
const PULLED = { ...THROWN, bend: 10, cant: 4, bulge: 0.08, tall: 0.97, wide: 1.02 };
const LEVER_PULL = {
  id: 'lever-pull',
  label: 'Lever pull',
  context: 'Work status rooms: a commit was observed. Moru throws the belt lever toward main; it claims nothing about the commit\'s content.',
  frames: 24,
  durationsMs: [420, 130, 110, 110, 110, 130, 130, 160, 200, 80, 80, 100, 200, 220, 130, 130, 160, 180, 160, 110, 110, 120, 130, 600],
  rest: { slot: 0, rise: 0, tilt: TILT.back },
  keys: [
    { at: 1, pose: { faceX: 5, faceY: 2, gazeX: 3, tall: 0.98, wide: 1.01, slot: 0.4, rightX: -6 }, ease: 'out' },
    { at: 2, pose: { ...AT_LEVER, rise: 0, tall: 1.01, tail: 6 } },
    { at: 3, pose: { ...AT_LEVER, rise: 0.4, bend: -2, tail: 8 } },
    { at: 4, pose: { ...AT_LEVER, rise: 0.8, bend: -2, tail: 4 } },
    { at: 5, pose: { ...AT_LEVER, rise: 1.08, rightX: -12, rightY: -8, tail: 2 }, shapes: BLINK },
    { at: 6, pose: { ...AT_LEVER, rightX: -10, rightY: -16, tail: 4 } },
    { at: 7, pose: { ...AT_LEVER, bend: -4, cant: -1.5, bulge: 0.04, tall: 0.99, ...onKnob(TILT.back), tail: -2 } },
    { at: 8, pose: { ...AT_LEVER, bend: -5, cant: -2, bulge: 0.05, tall: 0.98, ...onKnob(TILT.back), tail: -6 }, shapes: BLINK },
    { at: 9, pose: { ...AT_LEVER, bend: -1, tall: 0.99, ...onKnob(-1), tilt: -1, tail: 2 }, shapes: EFFORT },
    { at: 10, pose: { ...THROWN, bend: 3, cant: 1, ...onKnob(TILT.thrown), tail: 10 }, shapes: EFFORT },
    { at: 11, pose: { ...THROWN, bend: 7, cant: 2.5, bulge: 0.05, tall: 0.98, ...onKnob(TILT.thrown), tail: 14 }, shapes: EFFORT },
    { at: 12, pose: { ...PULLED, ...onKnob(TILT.thrown), tail: 8 }, shapes: BLINK },
    { at: 13, pose: { ...PULLED, ...onKnob(TILT.thrown), tail: 2 } },
    { at: 14, pose: { ...THROWN, bend: 6, cant: 2, bulge: 0.04, rightX: 4, rightY: -16, tail: 4 } },
    { at: 15, pose: { ...THROWN, bend: 2, rightX: -4, rightY: -8, tail: 6 }, shapes: GLAD },
    { at: 16, pose: { ...THROWN, faceY: 4, tall: 0.97, wide: 1.02, tail: 2 }, shapes: GLAD },
    { at: 17, pose: { ...THROWN, faceY: 0, tall: 1.01, tail: 6 }, shapes: GLAD },
    { at: 18, pose: { ...THROWN, rise: 0.7, tail: 2 }, shapes: { eyes: 'half' } },
    { at: 19, pose: { ...THROWN, rise: 0.35 } },
    { at: 20, pose: { ...THROWN, rise: 0, slot: 0.6, rightX: -10 } },
    { at: 21, pose: { faceX: 4, slot: 0.2, tilt: TILT.thrown, rightX: -4, tall: 1.02, tail: 8 } },
    { at: 22, pose: { tilt: TILT.thrown, tall: 0.99, wide: 1.01, tail: 2 } },
  ],
  props: [
    (pose, shapes, index, art) => {
      if (pose.rise <= 0.02) return [];
      const lever = art.lever(Math.round(pose.tilt)), line = art.rig.ground - UNIT;
      return [placed(art, lever, LEVER_SLOT.centre - lever.w / 2, line - Math.round(pose.rise * lever.h / UNIT) * UNIT, { only: aboveSlot(art) })];
    },
    (pose, shapes, index, art) => slotOf(LEVER_SLOT, pose, art),
  ],
};

/** The laptop's left edge: it stands in front of Moru's near flank, as the catalogue's laptop scene has it. */
const LAPTOP_LEFT = 180;
const AT_DESK = { lap: 1, faceX: 6, faceY: 2, gazeX: 3 };
/** The far flipper over the keys, lifted and struck down onto the floor line; the head dips a pixel with each strike. */
const STRUCK = { left: 'raised' };
const TAP = { ...AT_DESK, leftX: 52, leftY: -12, tail: 4 };
const STRIKE = { ...AT_DESK, leftX: 52, leftY: 0, faceY: 4, tall: 0.98, wide: 1.01, tail: 0 };
const READ = { ...AT_DESK, leftX: 52, leftY: -10, gazeX: 5, faceY: 0, tall: 1.01 };
const DESK_TYPE = {
  id: 'desk-type',
  label: 'Desk type',
  context: 'Work status rooms: a session is writing. A laptop comes up in front of Moru; it types, reads and lets it down, so the row opens and closes on the neutral pose.',
  frames: 32,
  durationsMs: [360, 130, 100, 100, 130, 150, 110, 110, 110, 110, 110, 110, 110, 240, 200, 110, 220, 110, 110, 110, 110, 110, 110, 110, 180, 90, 220, 160, 100, 100, 170, 500],
  rest: { lap: 0 },
  keys: [
    { at: 1, pose: { faceX: 4, faceY: 1, gazeX: 3, lap: 0.25, tall: 0.99, wide: 1.01 }, ease: 'out' },
    { at: 2, pose: { ...AT_DESK, lap: 0.5, tail: 6 } },
    { at: 3, pose: { ...AT_DESK, lap: 0.75, tall: 1.01, tail: 10 } },
    { at: 4, pose: { ...AT_DESK, leftX: 12, leftY: -4, tail: 4 }, shapes: BLINK },
    { at: 5, pose: { ...AT_DESK, leftX: 32, leftY: -8, tail: 2 } },
    { at: 6, pose: TAP },
    { at: 7, pose: STRIKE, shapes: STRUCK },
    { at: 8, pose: TAP },
    { at: 9, pose: STRIKE, shapes: { ...BLINK, ...STRUCK } },
    { at: 10, pose: TAP },
    { at: 11, pose: STRIKE, shapes: STRUCK },
    { at: 12, pose: { ...TAP, tail: 8 } },
    { at: 13, pose: READ },
    { at: 14, pose: { ...READ, tail: 8 } },
    { at: 15, pose: READ, shapes: BLINK },
    { at: 16, pose: { ...READ, gazeX: 4, faceY: 1, tall: 1 } },
    { at: 17, pose: STRIKE, shapes: STRUCK },
    { at: 18, pose: TAP },
    { at: 19, pose: STRIKE, shapes: STRUCK },
    { at: 20, pose: { ...TAP, tail: 8 } },
    { at: 21, pose: STRIKE, shapes: STRUCK },
    { at: 22, pose: TAP, shapes: BLINK },
    { at: 23, pose: { ...STRIKE, tail: -4 }, shapes: { ...GLAD, ...STRUCK } },
    { at: 24, pose: { ...TAP, tail: 6 }, shapes: GLAD },
    { at: 25, pose: { ...AT_DESK, leftX: 32, leftY: -8, tail: 2 }, shapes: GLAD },
    { at: 26, pose: { ...AT_DESK, leftX: 12, leftY: -4 }, shapes: GLAD },
    { at: 27, pose: { faceX: 5, faceY: 1, gazeX: 3, lap: 0.75, tall: 1.01, tail: 8 } },
    { at: 28, pose: { faceX: 4, gazeX: 2, lap: 0.5, tail: 4 } },
    { at: 29, pose: { faceX: 2, lap: 0.25, tail: 2 } },
    { at: 30, pose: { tall: 0.99, wide: 1.01 } },
  ],
  // The laptop rises from the floor line in front of the near flipper and sinks back behind it.
  props: [(pose, shapes, index, art) => pose.lap > 0.02 ? [placed(art, art.laptop, LAPTOP_LEFT, art.rig.ground - art.snap(pose.lap * art.laptop.h), { only: (x, y) => y < art.rig.ground })] : []],
};

/** Props of the organization clips rise from the floor line, so each opens and closes on the neutral pose. */
const aboveFloor = art => (x, y) => y < art.rig.ground;
const rising = (art, sprite, left, share) => [left, art.rig.ground - art.snap(share * sprite.h)];

/** The notepad's left edge, and how high the near paw holds it off the floor line, before the belly. */
const PAD_LEFT = 150;
const PAD_HELD = 14;
const AT_PAD = { pad: 1, faceX: 6, faceY: 2, gazeX: 3, gazeY: 2, rightX: -8, rightY: -8 };
/** Looking up and away, toward whoever is talking. */
const LISTEN = { pad: 1, faceX: -6, faceY: -6, gazeX: -3, lean: -3, tall: 1.03, wide: 0.98 };
const JOT = { ...AT_PAD, leftX: 24, leftY: -24, tail: 4 };
const JOT_DOWN = { ...AT_PAD, leftX: 26, leftY: -16, faceY: 4, tall: 0.99, tail: 0 };
const NOTEPAD_JOT = {
  id: 'notepad-jot',
  label: 'Notepad jot',
  context: 'Conversation panel, organization folder: the agent reads. A notepad comes up in front of Moru; it listens, nods and jots a line at a time, then lets the pad down. It claims nothing about what was read.',
  frames: 24,
  durationsMs: [360, 120, 110, 160, 260, 180, 160, 200, 180, 120, 150, 140, 240, 160, 180, 180, 130, 200, 220, 160, 120, 110, 130, 500],
  rest: { pad: 0, lines: 0 },
  keys: [
    { at: 1, pose: { faceX: 4, faceY: 1, gazeX: 3, pad: 0.35, tall: 0.99, wide: 1.01 }, ease: 'out' },
    { at: 2, pose: { ...AT_PAD, pad: 0.7, tail: 6 } },
    { at: 3, pose: { ...AT_PAD, tail: 2 } },
    { at: 4, pose: { ...LISTEN, tail: 6 } },
    { at: 5, pose: { ...LISTEN, faceY: -2, tall: 1.01, tail: 2 }, shapes: BLINK },
    { at: 6, pose: { ...LISTEN, tail: 4 } },
    { at: 7, pose: { ...LISTEN, faceY: -3, tall: 1.02, tail: 6 } },
    { at: 8, pose: JOT, shapes: STRUCK },
    { at: 9, pose: { ...JOT_DOWN, lines: 1 }, shapes: STRUCK },
    { at: 10, pose: { ...JOT, lines: 1 }, shapes: STRUCK },
    { at: 11, pose: { ...JOT_DOWN, lines: 2 }, shapes: { ...BLINK, ...STRUCK } },
    { at: 12, pose: { ...LISTEN, lines: 2, tail: 6 } },
    { at: 13, pose: { ...LISTEN, lines: 2, faceY: -2, tall: 1.01, tail: 2 }, shapes: BLINK },
    { at: 14, pose: { ...LISTEN, lines: 2, tail: 4 } },
    { at: 15, pose: { ...JOT, lines: 2 }, shapes: STRUCK },
    { at: 16, pose: { ...JOT_DOWN, lines: 3 }, shapes: STRUCK },
    { at: 17, pose: { ...JOT, lines: 3, tail: 6 }, shapes: { ...GLAD, ...STRUCK } },
    { at: 18, pose: { ...AT_PAD, lines: 3, tail: 2 }, shapes: GLAD },
    { at: 19, pose: { ...AT_PAD, lines: 3, tail: 6 } },
    { at: 20, pose: { faceX: 4, gazeX: 2, pad: 0.6, lines: 3, tail: 4 } },
    { at: 21, pose: { faceX: 2, pad: 0.25, lines: 3, tail: 2 } },
    { at: 22, pose: { tall: 0.99, wide: 1.01, lines: 3 } },
  ],
  // The pad rises from the floor line in front of the near flank; each jotted line stays once written.
  props: [(pose, shapes, index, art) => {
    if (pose.pad <= 0.02) return [];
    const [left, rise] = rising(art, art.notepad, PAD_LEFT, pose.pad), only = aboveFloor(art), top = rise - art.snap(PAD_HELD * pose.pad);
    return [
      placed(art, art.notepad, left, top, { underPaws: true, only }),
      ...Array.from({ length: Math.round(pose.lines) }, (_, line) => placed(art, art.jotted, left + RING + UNIT, top + RING + UNIT * (2 + 2 * line), { underPaws: true, only })),
    ];
  }],
};

/** Where each sheet stands, by its left edge: in front of each flank. */
const SHEET_LEFT = { first: 84, second: 170 };
const HOLDING = { sheets: 1, held: 1, leftX: -6, leftY: -20, rightX: -4, rightY: -20 };
const AT_FIRST = { ...HOLDING, faceX: -8, gazeX: -4, lean: -4, tall: 1.02, wide: 0.99 };
const AT_SECOND = { ...HOLDING, faceX: 8, gazeX: 4, lean: 4, tall: 1.02, wide: 0.99 };
const TWO_SHEETS = {
  id: 'two-sheets',
  label: 'Two sheets',
  context: 'Conversation panel, organization folder: the agent searches or compares. Moru holds up two sheets that tell one account differently and looks from one to the other. It claims no finding.',
  frames: 24,
  durationsMs: [360, 120, 120, 140, 160, 260, 220, 140, 280, 220, 140, 260, 160, 120, 300, 180, 240, 160, 200, 140, 120, 110, 130, 500],
  rest: { sheets: 0, held: 0 },
  keys: [
    { at: 1, pose: { sheets: 0.35, tall: 0.98, wide: 1.01, faceY: 2 }, ease: 'out' },
    { at: 2, pose: { sheets: 0.7, faceY: 3 } },
    { at: 3, pose: { sheets: 1, faceY: 2, leftX: -12, rightX: 8, leftY: -4, rightY: -4 } },
    { at: 4, pose: { ...HOLDING, faceY: -2, tall: 1.02, tail: 6 } },
    { at: 5, pose: { ...AT_FIRST, tail: 4 } },
    { at: 7, pose: { ...AT_FIRST, tail: 8 }, shapes: BLINK },
    { at: 8, pose: { ...AT_SECOND, tail: 4 }, ease: 'inOut' },
    { at: 10, pose: { ...AT_SECOND, tail: 6 } },
    { at: 11, pose: { ...AT_FIRST, tail: 2 } },
    { at: 12, pose: { ...AT_FIRST, faceY: -2, tail: 6 } },
    { at: 13, pose: { ...AT_SECOND, tail: 4 }, shapes: BLINK },
    { at: 14, pose: { ...AT_SECOND, cant: 2, bend: 2, tail: 8 } },
    { at: 16, pose: { ...AT_SECOND, cant: 2, bend: 2, tail: 4 } },
    { at: 17, pose: { ...HOLDING, faceY: 2, tail: 2 }, shapes: { eyes: 'half' } },
    { at: 18, pose: { ...HOLDING, faceY: 0, tail: 6 } },
    { at: 19, pose: { sheets: 1, held: 0.4, leftX: -12, rightX: 8, leftY: -4, rightY: -4, tail: 2 } },
    { at: 20, pose: { sheets: 0.65 } },
    { at: 21, pose: { sheets: 0.3, tall: 0.99 } },
    { at: 22, pose: { tall: 0.99, wide: 1.01 } },
  ],
  // Each sheet rises from the floor line in front of a flank, then is lifted by the paw under it.
  props: [(pose, shapes, index, art) => {
    if (pose.sheets <= 0.02) return [];
    const only = aboveFloor(art);
    return Object.entries(SHEET_LEFT).map(([name, left]) => {
      const sheet = art.sheets[name], [x, top] = rising(art, sheet, left, pose.sheets);
      return placed(art, sheet, x, top - art.snap(pose.held * 22), { only });
    });
  }],
};

/** The board's left edge and its floor slot: in front of the near flank, as the crate's slot is. */
const BOARD_LEFT = 200;
const BOARD_SLOT = { centre: 223, squares: 12 };
const AT_BOARD = { faceX: 6, faceY: 1, gazeX: 3, board: 1, slot: 1 };
/** Where the new note goes on the pin board: low on the side nearest Moru, below and left of the one already there. */
const PINNED = { noteX: BOARD_LEFT + UNIT };
const PIN_NOTE = {
  id: 'pin-note',
  label: 'Pin note',
  context: 'Conversation panel, organization folder: the agent writes. A pin board comes up beside Moru; it pins a note beside one already there and pats it down. It claims nothing about what was written.',
  frames: 24,
  durationsMs: [360, 120, 120, 140, 150, 130, 130, 150, 200, 110, 110, 180, 200, 160, 240, 260, 160, 200, 140, 120, 110, 110, 130, 500],
  rest: { board: 0, slot: 0, note: 0, noteX: 168, noteY: 20 },
  keys: [
    { at: 1, pose: { faceX: 4, gazeX: 2, slot: 0.5, tall: 0.99, wide: 1.01 }, ease: 'out' },
    { at: 2, pose: { ...AT_BOARD, board: 0.5, tail: 4 } },
    { at: 3, pose: { ...AT_BOARD, tail: 6 } },
    { at: 4, pose: { ...AT_BOARD, rightX: -10, rightY: -12, note: 1, noteX: 168, noteY: 20, tail: 2 }, shapes: BLINK },
    { at: 5, pose: { ...AT_BOARD, rightX: -8, rightY: -20, note: 1, noteX: 180, noteY: 14, tall: 1.02, tail: 4 } },
    { at: 6, pose: { ...AT_BOARD, rightX: -4, rightY: -18, note: 1, noteX: 194, noteY: 20, tall: 1.03, tail: 6 } },
    { at: 7, pose: { ...AT_BOARD, ...PINNED, rightX: 0, rightY: -14, note: 2, bend: 3, cant: 1, tall: 1.02 }, shapes: EFFORT },
    { at: 8, pose: { ...AT_BOARD, ...PINNED, rightX: 2, rightY: -14, note: 2, bend: 5, cant: 2, tail: 8 }, shapes: EFFORT },
    { at: 9, pose: { ...AT_BOARD, ...PINNED, rightX: -4, rightY: -14, note: 2, bend: 2, tail: 4 } },
    { at: 10, pose: { ...AT_BOARD, ...PINNED, rightX: 2, rightY: -14, note: 2, bend: 4, cant: 1, tail: 8 }, shapes: BLINK },
    { at: 11, pose: { ...AT_BOARD, ...PINNED, rightX: -6, rightY: -6, note: 2, tail: 4 } },
    { at: 12, pose: { ...AT_BOARD, ...PINNED, note: 2, tall: 1.02, tail: 8 }, shapes: GLAD },
    { at: 13, pose: { ...AT_BOARD, ...PINNED, note: 2, faceY: 3, tall: 0.98, wide: 1.02, tail: 2 }, shapes: GLAD },
    { at: 14, pose: { ...AT_BOARD, ...PINNED, note: 2, faceX: 0, gazeX: 0, faceY: 0, tail: 6 } },
    { at: 16, pose: { ...AT_BOARD, ...PINNED, note: 2, faceX: 2, gazeX: 1, tail: 2 }, shapes: { eyes: 'half' } },
    { at: 17, pose: { ...AT_BOARD, ...PINNED, note: 2, tail: 6 } },
    { at: 18, pose: { ...AT_BOARD, ...PINNED, note: 2, board: 0.75, tail: 4 } },
    { at: 19, pose: { ...AT_BOARD, ...PINNED, note: 2, board: 0.45 } },
    { at: 20, pose: { faceX: 4, gazeX: 2, ...PINNED, note: 2, board: 0.15, slot: 0.8 } },
    { at: 21, pose: { faceX: 2, slot: 0.3 } },
    { at: 22, pose: { tall: 0.99, wide: 1.01 } },
  ],
  // The board rises through its slot; the note comes up from behind the belly in the paw and, once pinned, goes down with the board.
  props: [
    (pose, shapes, index, art) => {
      if (pose.board <= 0.02) return [];
      const [left, top] = rising(art, art.pinBoard, BOARD_LEFT, pose.board), only = aboveSlot(art), out = [placed(art, art.pinBoard, left, top, { only })];
      if (pose.note >= 1.5) out.push(placed(art, art.note, pose.noteX, top + UNIT * 5, { only }));
      return out;
    },
    (pose, shapes, index, art) => pose.note >= 0.5 && pose.note < 1.5 ? [placed(art, art.note, pose.noteX, 150 + pose.noteY, { behind: index === 4 })] : [],
    (pose, shapes, index, art) => slotOf(BOARD_SLOT, pose, art),
  ],
};

/** Pointing at the first box, then along the line to the second. */
const AT_BOXES = { faceX: 6, faceY: 1, gazeX: 3, board: 1, slot: 1 };
const POINT_FIRST = { ...AT_BOXES, rightX: -10, rightY: -40, gazeY: -2 };
const POINT_SECOND = { ...AT_BOXES, rightX: -6, rightY: -16, gazeX: 4, faceY: 3 };
const BOARD_POINT = {
  id: 'board-point',
  label: 'Board point',
  context: 'Conversation panel, organization folder: the agent answers. A small board of two boxes joined by a line comes up; Moru points along it and looks out to whoever asked. It claims no conclusion.',
  frames: 24,
  durationsMs: [360, 120, 120, 150, 160, 240, 180, 150, 150, 160, 240, 200, 160, 260, 200, 260, 180, 160, 140, 120, 110, 110, 130, 500],
  rest: { board: 0, slot: 0 },
  keys: [
    { at: 1, pose: { faceX: 4, gazeX: 2, slot: 0.5, tall: 0.99, wide: 1.01 }, ease: 'out' },
    { at: 2, pose: { ...AT_BOXES, board: 0.5, tail: 4 } },
    { at: 3, pose: { ...AT_BOXES, tail: 6 } },
    { at: 4, pose: { ...AT_BOXES, rightX: -8, rightY: -20, tail: 4 } },
    { at: 5, pose: { ...POINT_FIRST, tail: 6 } },
    { at: 6, pose: { ...POINT_FIRST, tail: 2 }, shapes: BLINK },
    { at: 7, pose: { ...POINT_FIRST, rightX: -8, rightY: -32, tail: 4 } },
    { at: 8, pose: { ...POINT_FIRST, rightX: -6, rightY: -24, gazeX: 4, faceY: 2, tail: 6 } },
    { at: 9, pose: { ...POINT_SECOND, tail: 4 } },
    { at: 10, pose: { ...POINT_SECOND, tail: 8 } },
    { at: 11, pose: { ...POINT_SECOND, faceX: 0, gazeX: 0, faceY: -2, tall: 1.02, tail: 4 }, shapes: GLAD },
    { at: 12, pose: { ...POINT_SECOND, faceX: -2, gazeX: -1, faceY: 1, tall: 0.99, wide: 1.01, tail: 8 }, shapes: GLAD },
    { at: 13, pose: { ...POINT_SECOND, faceX: 0, gazeX: 0, faceY: -1, tall: 1.01, tail: 4 } },
    { at: 14, pose: { ...POINT_FIRST, faceX: 2, gazeX: 1, tail: 6 } },
    { at: 15, pose: { ...POINT_FIRST, tail: 2 }, shapes: BLINK },
    { at: 16, pose: { ...POINT_SECOND, tail: 6 } },
    { at: 17, pose: { ...AT_BOXES, rightX: -6, rightY: -6, faceX: 0, gazeX: 0, tail: 4 }, shapes: GLAD },
    { at: 18, pose: { ...AT_BOXES, faceX: 2, gazeX: 1, board: 0.7, tail: 2 } },
    { at: 19, pose: { ...AT_BOXES, board: 0.4 } },
    { at: 20, pose: { faceX: 4, gazeX: 2, board: 0.1, slot: 0.8 } },
    { at: 21, pose: { faceX: 2, slot: 0.3 } },
    { at: 22, pose: { tall: 0.99, wide: 1.01 } },
  ],
  // The board rises through its slot in front of the near flank and sinks back; the pointing paw touches its edge from behind.
  props: [
    (pose, shapes, index, art) => {
      if (pose.board <= 0.02) return [];
      const [left, top] = rising(art, art.boxesBoard, BOARD_LEFT, pose.board);
      return [placed(art, art.boxesBoard, left, top, { only: aboveSlot(art) })];
    },
    (pose, shapes, index, art) => slotOf(BOARD_SLOT, pose, art),
  ],
};

/** Off the floor and going right: the body long and low with the nose up, the head pushed forward. */
const LONG = { tall: 0.8, wide: 1.16, lean: 12, bulge: -0.06, lift: 18, pitch: 12, faceX: 12, faceY: -4, gazeX: 4 };
const PADDLE = { left: 'raised', right: 'raised' }, SWEPT_BACK = { left: 'swept', right: 'swept' };
/** One stroke of the flippers through the air: reached forward, pulled under, trailed behind. */
const STROKE = [
  { pose: { ...LONG, leftX: -4, leftY: 2, rightY: 4, tail: -8 }, shapes: PADDLE },
  { pose: { ...LONG, leftX: -12, rightX: -22, tail: 2 }, shapes: SWEPT_BACK },
  { pose: { ...LONG, tall: 0.78, wide: 1.18, leftX: -14, leftY: -4, rightX: -38, rightY: -4, tail: 12 }, shapes: SWEPT_BACK },
];
const strokeFrom = at => STROKE.map((key, i) => ({ at: at + i, ...key }));
const GLIDE = {
  id: 'glide',
  label: 'Glide',
  context: 'The conversation panel opens or hides: Moru crosses the window between its place and the panel\'s header. Poses 5, 6 and 7 are the stroke the crossing holds; the app moves the cell.',
  frames: 24,
  travel: true,
  airborne: true,
  durationsMs: [420, 60, 60, 60, 60, 90, 90, 120, 90, 90, 120, 90, 90, 120, 90, 90, 120, 60, 60, 80, 90, 100, 120, 600],
  keys: [
    { at: 1, pose: { ...CROUCH, tail: -2 }, ease: 'out' },
    { at: 2, pose: { tall: 0.86, wide: 1.08, bulge: 0.08, faceX: 6, faceY: 2, lean: 4, tail: -4 }, shapes: BLINK },
    { at: 4, pose: { tall: 0.96, wide: 1.06, lean: 12, lift: 12, pitch: 14, faceX: 12, faceY: -4, gazeX: 4, tail: -6 }, shapes: PADDLE, ease: 'out' },
    ...strokeFrom(5), ...strokeFrom(8), ...strokeFrom(11), ...strokeFrom(14),
    { at: 18, pose: { tall: 0.98, wide: 1.04, lean: 4, lift: 8, faceX: 6, tail: 6 }, shapes: PADDLE },
    { at: 19, pose: { tall: 0.88, wide: 1.08, bulge: 0.08, faceY: 2, tail: -4 }, shapes: BLINK },
    { at: 21, pose: { tall: 1.02, wide: 0.99, faceY: -1, tail: 4 } },
    { at: 22, pose: { tall: 0.99, tail: 2 } },
  ],
};

/** Held by the back: the head drawn up, the weight sunk to the belly, nothing under the flippers. */
const DANGLE = { tall: 1.09, wide: 0.93, bulge: 0.03, lift: 18, faceY: -2, tail: -14, leftX: 8, leftY: 12, rightX: -8, rightY: 12 };
const HANGING = { left: 'hung', right: 'hung', mouth: 'open' };
const PICKED_UP = {
  id: 'picked-up',
  label: 'Picked up',
  context: 'The person drags Moru to another place. Pose 6 is held while the pointer holds it; it swings only while the pointer moves. It claims nothing about the work.',
  frames: 24,
  airborne: true,
  durationsMs: [420, 80, 70, 70, 80, 90, 260, 130, 130, 160, 130, 130, 160, 130, 130, 160, 130, 90, 60, 80, 100, 110, 120, 600],
  keys: [
    { at: 1, pose: { ...CROUCH, tail: -2 }, ease: 'out' },
    { at: 3, pose: { tall: 1.06, wide: 0.95, bulge: 0.02, lift: 8, faceY: -4, tail: -4 }, shapes: { mouth: 'open' }, ease: 'out' },
    { at: 6, pose: DANGLE, shapes: HANGING, ease: 'out' },
    { at: 9, pose: { ...DANGLE, bend: 6, leftX: 4, rightX: -12, tail: -10 }, shapes: HANGING },
    { at: 12, pose: { ...DANGLE, bend: -4, leftX: 12, rightX: -4, tail: -18 }, shapes: HANGING },
    { at: 15, pose: { ...DANGLE, bend: 2, tail: -12 }, shapes: HANGING },
    { at: 16, pose: DANGLE, shapes: HANGING },
    { at: 18, pose: { tall: 1.06, wide: 0.95, lift: 6, faceY: -2, tail: 6 }, ease: 'in' },
    { at: 19, pose: { tall: 0.9, wide: 1.08, bulge: 0.1, faceY: 4, tail: -6 }, shapes: BLINK },
    { at: 21, pose: { tall: 1.03, wide: 0.98, faceY: -1, tail: 6 } },
    { at: 22, pose: { tall: 0.99, tail: 2 } },
  ],
};

/** Knocked back: the head tipped away over a body that is still up, so it is never the low flat shape of sleep. */
const REELING = { tall: 0.99, wide: 1.01, bulge: 0.08, bend: -20, cant: -8, faceX: -4, faceY: 2, tail: -12, leftX: -6, rightX: 6 };
const OUT = { eyes: 'crossed', mouth: 'open' };
const CUT_OFF = {
  id: 'cut-off',
  label: 'Cut off',
  context: 'The conversation ended in an error or the agent program stopped answering. Pose 14 is held until the person opens the panel; crossed eyes appear in no other clip.',
  frames: 24,
  durationsMs: [420, 100, 90, 160, 80, 80, 80, 80, 90, 90, 110, 130, 130, 160, 420, 160, 160, 160, 140, 120, 120, 120, 130, 600],
  keys: [
    { at: 1, pose: { tall: 0.98, wide: 1.01, faceY: 1 }, ease: 'out' },
    { at: 3, pose: { tall: 1.05, wide: 0.97, faceY: -4, tail: 8 } },
    { at: 4, pose: { tall: 1.04, wide: 0.98, bend: -4, faceY: -3, tail: 4 }, shapes: { eyes: 'squint', mouth: 'open' } },
    { at: 9, pose: REELING, shapes: OUT, ease: 'linear' },
    { at: 11, pose: { ...REELING, bend: -14, cant: -5, tail: -6 }, shapes: OUT },
    { at: 14, pose: REELING, shapes: OUT },
    { at: 16, pose: REELING, shapes: OUT },
    { at: 21, pose: { tall: 1, bend: -2, faceY: 1, tail: 2 }, shapes: { eyes: 'half' }, ease: 'linear' },
    { at: 22, pose: { tail: 2 }, shapes: BLINK },
  ],
};
/** The flipper on the face's side held up beside the head, the body leant the other way to make room for it. */
const HAND_UP = { lean: -8, faceX: -16, faceY: -5, tall: 1.05, wide: 0.97, slide: -12 };
const WAVE_OUT = { ...HAND_UP, rightX: 12, rightY: -46, tail: 10 }, WAVE_IN = { ...HAND_UP, rightX: 6, rightY: -66, tail: 2 };
const CALLS = { mouth: 'open', right: 'raised', flank: 'round' };
const CALL_OUT = {
  id: 'call-out',
  label: 'Call out',
  context: 'On the screen, over other apps: an answer is awaited. Moru hops for attention, then waves a flipper held high.',
  frames: 24,
  airborne: true,
  durationsMs: [420, 90, 100, 70, 70, 90, 70, 70, 100, 100, 130, 110, 130, 110, 130, 110, 130, 110, 130, 110, 160, 120, 130, 600],
  keys: [
    { at: 1, pose: { ...CROUCH, tail: -4 }, ease: 'out' },
    { at: 2, pose: { tall: 1.08, wide: 0.95, faceY: -6, tail: 10 }, shapes: { mouth: 'open' } },
    ...hop(3, SMALL_HOP, { faceY: -5 }, { mouth: 'open' }),
    { at: 9, pose: { ...HAND_UP, rightY: -30, tail: 6 }, shapes: CALLS },
    ...[10, 12, 14, 16, 18].flatMap(at => [{ at, pose: WAVE_OUT, shapes: CALLS }, { at: at + 1, pose: WAVE_IN, shapes: CALLS }]),
    { at: 20, pose: { ...HAND_UP, slide: -6, rightY: -24, tail: 6 }, shapes: { ...GLAD, right: 'raised', flank: 'round' } },
    { at: 21, pose: { tall: 0.98, wide: 1.02, faceY: 1, tail: -2 }, shapes: GLAD },
    { at: 22, pose: { tail: 2 } },
  ],
  props: [(pose, shapes, index, art) => {
    if (index < 2 || index > 8) return [];
    const mark = art.notice[index % 3 ? 'small' : 'large'], crown = crownOf(pose, art);
    return [placed(art, mark, crown.x - mark.w / 2, crown.y - 14 - mark.h)];
  }],
};

/** Both paws brought together before the chest, the eyes turned up. */
const BEG = { leftX: 28, rightX: -28, leftY: -14, rightY: -14, faceX: -4, faceY: -3, tall: 1.04, wide: 0.98 };
const BEGS = { brows: 'sad', left: 'raised', right: 'raised', flank: 'round' };
const PLEAD = {
  id: 'plead',
  label: 'Plead',
  context: 'On the screen, over other apps: an answer is awaited. Moru asks with both paws together; pose 6 is held while it waits.',
  frames: 24,
  durationsMs: [420, 100, 110, 120, 140, 300, 110, 110, 110, 160, 110, 110, 110, 260, 110, 110, 110, 160, 110, 160, 130, 120, 130, 600],
  keys: [
    { at: 1, pose: { tall: 0.98, wide: 1.01, faceY: 2 }, ease: 'out' },
    { at: 3, pose: { ...BEG, leftY: -6, rightY: -6, leftX: 18, rightX: -18 }, shapes: BEGS },
    { at: 5, pose: BEG, shapes: BEGS },
    { at: 7, pose: { ...BEG, leftY: -22, rightY: -22, bend: -8, cant: -4, tail: 8 }, shapes: BEGS },
    { at: 9, pose: { ...BEG, bend: -8, cant: -4 }, shapes: BEGS },
    { at: 11, pose: { ...BEG, leftY: -22, rightY: -22, bend: 8, cant: 4, tail: 8 }, shapes: BEGS },
    { at: 13, pose: { ...BEG, bend: 8, cant: 4 }, shapes: BEGS },
    { at: 14, pose: { ...BEG, bend: 4, cant: 2 }, shapes: { ...BEGS, ...BLINK } },
    { at: 15, pose: { ...BEG, leftY: -22, rightY: -22, tail: 8 }, shapes: BEGS },
    { at: 17, pose: BEG, shapes: BEGS },
    { at: 19, pose: { ...BEG, tail: 4 }, shapes: BEGS },
    { at: 21, pose: { leftX: 10, rightX: -10, faceY: -2, tall: 1.01 }, shapes: { left: 'raised', right: 'raised' } },
    { at: 22, pose: { tall: 0.99 } },
  ],
};

/** Turned away from the person with the cheeks blown out. */
const HUFF = { faceX: -14, faceY: 2, tall: 0.96, wide: 1.04, bulge: 0.08, tail: -6 };
const CROSS = { eyes: 'half', brows: 'cross', mouth: 'sorry' };
const SULK = {
  id: 'sulk',
  label: 'Sulk',
  context: 'On the screen, over other apps: an answer has been awaited for long. Moru turns away, slaps the floor with a flipper and looks back; pose 13 is held.',
  frames: 24,
  durationsMs: [420, 100, 110, 130, 260, 80, 90, 80, 90, 80, 220, 160, 420, 160, 160, 260, 140, 160, 200, 140, 130, 120, 130, 600],
  keys: [
    { at: 1, pose: { tall: 1.02, faceY: -2 }, ease: 'out' },
    { at: 3, pose: { ...HUFF, tall: 1, wide: 1.01 }, shapes: CROSS },
    { at: 4, pose: HUFF, shapes: CROSS },
    ...[5, 7].flatMap(at => [{ at, pose: { ...HUFF, rightY: -16, rightX: 2, tail: 8 }, shapes: { ...CROSS, right: 'raised', flank: 'round' } }, { at: at + 1, pose: { ...HUFF, tail: -8 }, shapes: CROSS }]),
    { at: 9, pose: { ...HUFF, rightY: -16, rightX: 2, tail: 8 }, shapes: { ...CROSS, right: 'raised', flank: 'round' } },
    { at: 10, pose: HUFF, shapes: CROSS },
    { at: 12, pose: { ...HUFF, tail: 0 }, shapes: CROSS },
    { at: 14, pose: { ...HUFF, gazeX: 10, tail: 2 }, shapes: { ...CROSS, eyes: undefined } },
    { at: 15, pose: { ...HUFF, gazeX: 10, tail: 4 }, shapes: { ...CROSS, eyes: undefined } },
    { at: 17, pose: HUFF, shapes: CROSS },
    { at: 19, pose: { ...HUFF, faceX: -6, tall: 0.98 }, shapes: { eyes: 'half' } },
    { at: 21, pose: { tall: 1.01, tail: 4 } },
    { at: 22, pose: { tall: 0.99 } },
  ],
  // Two breaths blown out hard past the cheek he turned away.
  props: [(pose, shapes, index, art) => [10, 17].flatMap(start => {
    const age = index - start;
    if (age < 0 || age > 2) return [];
    return [placed(art, art.puff[age === 1 ? 'large' : 'small'], 70 - age * 10, 74 - age * 8)];
  })],
};

const WEEP = { faceX: -4, tall: 0.95, wide: 1.03, bulge: 0.08, faceY: 6, tail: -12, leftX: -2, rightX: 2 };
const WEEPS = { eyes: 'asleep', brows: 'sad', mouth: 'sorry' };
const TEARFUL = {
  id: 'tearful',
  label: 'Tearful',
  context: 'On the screen, over other apps: work stopped by an error. Moru sobs and looks up through tears; pose 17 is held. It never plays for a stop the person asked for.',
  frames: 24,
  durationsMs: [420, 110, 130, 150, 240, 110, 110, 110, 110, 110, 110, 110, 110, 200, 160, 200, 420, 160, 160, 160, 140, 120, 130, 600],
  keys: [
    { at: 1, pose: { faceY: 2, tall: 0.99 }, shapes: { brows: 'sad' }, ease: 'out' },
    { at: 4, pose: { ...WEEP, tall: 0.97 }, shapes: { brows: 'sad', mouth: 'sorry' } },
    ...[5, 7, 9, 11].flatMap(at => [{ at, pose: { ...WEEP, tall: 0.98, faceY: 3, tail: -6 }, shapes: WEEPS }, { at: at + 1, pose: { ...WEEP, tall: 0.95 }, shapes: WEEPS }]),
    { at: 14, pose: { ...WEEP, faceY: 3 }, shapes: { brows: 'sad', mouth: 'sorry' } },
    { at: 16, pose: { ...WEEP, faceY: 3, tail: -8 }, shapes: { brows: 'sad', mouth: 'sorry' } },
    { at: 18, pose: { ...WEEP, faceY: 4 }, shapes: WEEPS },
    { at: 20, pose: { tall: 0.98, faceY: 2, tail: -2 }, shapes: { eyes: 'half' } },
    { at: 22, pose: { tail: 2 } },
  ],
  // From each eye tears roll down the cheek one after another, on the outer side and clear of the mouth.
  props: [(pose, shapes, index, art) => {
    if (index < 5 || index > 18) return [];
    return art.rig.eyes.flatMap((eye, side) => {
      const age = (index + side * 2) % 4, size = age ? 'large' : 'small', tear = art.tear[size];
      return [placed(art, tear, eye.x + pose.faceX - tear.w / 2, eye.y + pose.faceY + 18 + age * 7, { underPaws: true })];
    });
  }],
};

/** The chest out and the chin up. */
const PROUD_CHEST = { tall: 1.1, wide: 0.97, bulge: -0.06, faceY: -12, lean: 2, tail: 12, leftX: 4, rightX: -4 };
const SMUG = { ...GLAD, flank: 'round' };
const PROUD = {
  id: 'proud',
  label: 'Proud',
  context: 'On the screen, over other apps: a turn the person waited long for has ended. Moru puts its chest out; it does not say that the work is right. Pose 14 is held.',
  frames: 24,
  durationsMs: [420, 100, 110, 130, 220, 130, 110, 130, 110, 130, 110, 130, 180, 420, 160, 160, 160, 160, 160, 140, 130, 120, 130, 600],
  keys: [
    { at: 1, pose: { ...CROUCH, tail: -4 }, ease: 'out' },
    { at: 4, pose: PROUD_CHEST, shapes: SMUG },
    ...[6, 8, 10].flatMap(at => [{ at: at - 1, pose: { ...PROUD_CHEST, lean: -4, faceX: -4, tail: 4 }, shapes: { ...SMUG, mouth: 'open' } }, { at, pose: { ...PROUD_CHEST, lean: 6, faceX: 2 }, shapes: { ...SMUG, mouth: 'open' } }]),
    { at: 13, pose: PROUD_CHEST, shapes: SMUG },
    { at: 15, pose: { ...PROUD_CHEST, tail: 4 }, shapes: SMUG },
    { at: 17, pose: PROUD_CHEST, shapes: SMUG },
    { at: 19, pose: { tall: 1.03, faceY: -4, tail: 6 }, shapes: SMUG },
    { at: 21, pose: { tall: 0.99, tail: 2 } },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    if (index < 4 || index > 17) return [];
    const small = index % 4 < 2, spark = art.spark[small ? 'small' : 'large'], other = art.spark[small ? 'large' : 'small'];
    return [placed(art, spark, 58 - spark.w / 2, 64 - spark.h / 2), placed(art, other, 226 - other.w / 2, 58 - other.h / 2)];
  }],
};

/** A sway to one side with the flipper of the other flung up, and a beat low between two sways. */
const SWAY_LEFT = { lean: -12, cant: -6, faceX: -10, faceY: -5, tall: 1.04, wide: 0.98, slide: -10, rightX: 12, rightY: -50, tail: 14 };
const SWAY_RIGHT = { lean: 12, cant: 6, faceX: 4, faceY: -5, tall: 1.04, wide: 0.98, slide: -4, leftX: -10, leftY: -44, tail: -8 };
const BEAT = { tall: 0.95, wide: 1.03, faceX: -4, faceY: 2, slide: -6 };
const FLUNG_RIGHT = { ...GLAD, mouth: 'open', right: 'raised', flank: 'round' }, FLUNG_LEFT = { ...GLAD, mouth: 'open', left: 'raised', flank: 'round' };
const LOOK_AT_ME = {
  id: 'look-at-me',
  label: 'Look at me',
  context: 'On the screen, over other apps: an answer is awaited. Moru dances from side to side, a flipper flung up at each sway, to be looked at.',
  frames: 24,
  airborne: true,
  durationsMs: [420, 100, 110, 130, 100, 110, 130, 100, 110, 130, 100, 110, 130, 100, 90, 80, 90, 100, 110, 130, 110, 120, 120, 600],
  keys: [
    { at: 1, pose: BEAT, shapes: GLAD, ease: 'out' },
    ...[2, 8].flatMap(at => [
      { at, pose: { ...SWAY_LEFT, rightY: -30 }, shapes: FLUNG_RIGHT }, { at: at + 1, pose: SWAY_LEFT, shapes: FLUNG_RIGHT }, { at: at + 2, pose: BEAT, shapes: GLAD },
      { at: at + 3, pose: { ...SWAY_RIGHT, leftY: -26 }, shapes: FLUNG_LEFT }, { at: at + 4, pose: SWAY_RIGHT, shapes: FLUNG_LEFT }, { at: at + 5, pose: BEAT, shapes: GLAD },
    ]),
    { at: 14, pose: { tall: 1.05, wide: 0.97, lift: 10, faceY: -5, tail: 8 }, shapes: FLAPPING },
    { at: 15, pose: { lift: 18, faceY: -5, bulge: -0.05, tail: 12, ...FLAP_UP }, shapes: FLAPPING },
    { at: 16, pose: { tall: 1.03, wide: 0.98, lift: 10, faceY: -5, tail: 6 }, shapes: FLAPPING },
    { at: 17, pose: { ...CROUCH, tail: -6 }, shapes: GLAD },
    { at: 19, pose: { tall: 1.03, wide: 0.98, faceY: -3, tail: 10 }, shapes: { ...GLAD, mouth: 'open' } },
    { at: 21, pose: { tall: 0.99, tail: 2 }, shapes: GLAD },
    { at: 22, pose: {} },
  ],
};

/** The head bowed low over the front flippers. */
const BOWED = { tall: 0.92, wide: 1.03, bulge: 0.06, bend: 8, cant: 5, faceX: 2, faceY: 8, leftX: 6, rightX: -6, tail: 8 };
const THANKS = {
  id: 'thanks',
  label: 'Thanks',
  context: 'On the screen, over other apps: the awaited answer came. Moru bows and sends two hearts up.',
  frames: 24,
  durationsMs: [420, 100, 110, 130, 130, 220, 260, 130, 110, 110, 120, 120, 120, 120, 120, 120, 120, 120, 120, 110, 110, 110, 120, 600],
  keys: [
    { at: 1, pose: { tall: 1.02, faceY: -2 }, ease: 'out' },
    { at: 4, pose: BOWED, shapes: GLAD },
    { at: 6, pose: BOWED, shapes: GLAD },
    { at: 9, pose: { tall: 1.05, wide: 0.97, faceY: -6, tail: 12 }, shapes: { ...GLAD, mouth: 'open' } },
    { at: 12, pose: { tall: 1.04, wide: 0.98, faceY: -5, bend: -6, cant: -3, tail: 4 }, shapes: { ...GLAD, mouth: 'open' } },
    { at: 15, pose: { tall: 1.04, wide: 0.98, faceY: -5, bend: 6, cant: 3, tail: 12 }, shapes: { ...GLAD, mouth: 'open' } },
    { at: 18, pose: { tall: 1.02, faceY: -3, tail: 6 }, shapes: GLAD },
    { at: 21, pose: { tall: 0.99, tail: 2 }, shapes: GLAD },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => [9, 13].flatMap((start, second) => {
    const age = index - start;
    if (age < 0 || age > 6) return [];
    const heart = art.heart[age && age < 6 ? 'large' : 'small'];
    return [placed(art, heart, (second ? 72 : 222) + (age % 2 ? 2 : -2) - heart.w / 2, 82 - age * 7 - heart.h / 2)];
  })],
};

const HOP_OUT = {
  id: 'hop-out',
  label: 'Hop out',
  context: 'On the screen, over other apps: Moru leaves. Poses 6 to 9 are held off the floor while the window carries it up to the menu bar.',
  frames: 12,
  airborne: true,
  durationsMs: [420, 80, 110, 90, 60, 120, 120, 120, 120, 90, 110, 600],
  keys: [
    { at: 1, pose: { ...CROUCH, tail: -4 }, ease: 'out' },
    { at: 2, pose: { tall: 0.9, wide: 1.05, bulge: 0.08, faceY: 2, tail: -8 }, shapes: BLINK },
    { at: 3, pose: { ...CROUCH, tail: 2 }, shapes: GLAD },
    { at: 4, pose: { tall: 1.06, wide: 0.96, lift: 8, faceY: -5, tail: -6 }, shapes: GLAD },
    ...[5, 7].flatMap(at => [{ at, pose: { tall: 1.04, wide: 0.97, lift: 16, faceY: -6, tail: -10, ...FLAP_UP }, shapes: FLAPPING }, { at: at + 1, pose: { tall: 1.04, wide: 0.97, lift: 16, faceY: -6, tail: -4, ...FLAP_DOWN }, shapes: FLAPPING }]),
    { at: 9, pose: { tall: 1.02, lift: 6, faceY: -2 }, shapes: GLAD },
    { at: 10, pose: { ...CROUCH }, shapes: GLAD },
  ],
};

/** Close to the glass with a flipper drawn back, and the flipper on the glass. */
const DRAWN_BACK = { lean: -6, faceX: -20, faceY: -3, tall: 1.04, slide: -22, rightX: 8, rightY: -34, tail: 6 };
const ON_GLASS = { ...DRAWN_BACK, tall: 1.05, wide: 1.02, faceX: -18, rightX: 2, rightY: -30, tail: -2 };
const RAPS = { right: 'rap', flank: 'round' }, READY = { right: 'raised', flank: 'round' };
/** Two raps, the second right after the first. */
const RAP_TWICE = (at, face) => [0, 2].flatMap(by => [{ at: at + by, pose: ON_GLASS, shapes: { ...face, ...RAPS } }, { at: at + by + 1, pose: DRAWN_BACK, shapes: { ...face, ...READY } }]);
/** The strokes that show while a flipper is on the glass. */
const hits = (pose, shapes, index, art) => {
  if (shapes.right !== 'rap') return [];
  return [placed(art, art.hit, 226 + pose.slide + pose.rightX - art.hit.w / 2, art.rig.ground - 24 + pose.rightY - art.hit.h / 2)];
};
const KNOCK = {
  id: 'knock',
  label: 'Knock',
  context: 'On the screen, over other apps: an answer is awaited. Moru raps twice on the glass, listens, and raps twice more.',
  frames: 24,
  durationsMs: [420, 90, 100, 100, 90, 110, 90, 130, 260, 260, 150, 110, 90, 110, 90, 130, 260, 220, 130, 120, 110, 110, 120, 600],
  keys: [
    { at: 1, pose: { faceX: -8, slide: -8, tall: 1.01 }, ease: 'out' },
    { at: 2, pose: { ...DRAWN_BACK, faceX: -14, slide: -16, rightY: -24 }, shapes: READY },
    { at: 3, pose: DRAWN_BACK, shapes: READY },
    ...RAP_TWICE(4, {}),
    { at: 8, pose: { ...DRAWN_BACK, bend: 8, cant: 4, gazeY: -2 }, shapes: READY },
    { at: 9, pose: { ...DRAWN_BACK, bend: 8, cant: 4 }, shapes: { ...READY, ...BLINK } },
    { at: 10, pose: DRAWN_BACK, shapes: { ...READY, mouth: 'open' } },
    ...RAP_TWICE(11, { mouth: 'open' }),
    { at: 15, pose: { ...DRAWN_BACK, bend: -6, cant: -3 }, shapes: { ...READY, brows: 'sad' } },
    { at: 17, pose: { ...DRAWN_BACK, bend: -6, cant: -3 }, shapes: { ...READY, brows: 'sad' } },
    { at: 19, pose: { faceX: -10, slide: -10, rightY: -10, tall: 1.01 }, shapes: READY },
    { at: 21, pose: { tall: 0.99, tail: 2 } },
    { at: 22, pose: {} },
  ],
  props: [hits],
};

/** Both cheeks hot: the body low and wide, the face pushed forward. */
const FUMING = { tall: 0.98, wide: 1.03, bulge: 0.05, faceX: -6, faceY: 1, slide: -8 };
const SHOUTS = { brows: 'cross', mouth: 'open' };
const ANGRY = {
  id: 'angry',
  label: 'Angry',
  context: 'On the screen, over other apps: an answer has been awaited for long. Moru stamps, lets off steam and raps hard on the glass. It never plays for an error.',
  frames: 32,
  durationsMs: [420, 100, 110, 80, 80, 80, 80, 80, 80, 80, 80, 80, 180, 110, 80, 70, 80, 70, 80, 110, 160, 100, 80, 70, 80, 70, 80, 160, 220, 140, 120, 600],
  keys: [
    { at: 1, pose: { tall: 0.97, wide: 1.03, faceY: 2 }, shapes: { brows: 'cross' }, ease: 'out' },
    { at: 2, pose: FUMING, shapes: { brows: 'cross', mouth: 'sorry' } },
    ...[3, 7].flatMap(at => [
      { at, pose: { ...FUMING, slide: -12, leftX: -4, leftY: -18, tail: 12 }, shapes: { ...SHOUTS, left: 'raised' } }, { at: at + 1, pose: { ...FUMING, tail: -6 }, shapes: SHOUTS },
      { at: at + 2, pose: { ...FUMING, slide: -4, rightX: -2, rightY: -18, tail: 12 }, shapes: { ...SHOUTS, right: 'raised', flank: 'round' } }, { at: at + 3, pose: { ...FUMING, tail: -6 }, shapes: SHOUTS },
    ]),
    { at: 12, pose: { ...FUMING, tall: 1.01 }, shapes: CROSS },
    { at: 13, pose: DRAWN_BACK, shapes: { ...SHOUTS, ...READY } },
    ...RAP_TWICE(14, SHOUTS), { at: 18, pose: ON_GLASS, shapes: { ...SHOUTS, ...RAPS } },
    { at: 20, pose: DRAWN_BACK, shapes: { ...CROSS, ...READY } },
    { at: 21, pose: DRAWN_BACK, shapes: { ...SHOUTS, ...READY } },
    ...RAP_TWICE(22, SHOUTS), { at: 26, pose: ON_GLASS, shapes: { ...SHOUTS, ...RAPS } },
    { at: 28, pose: { ...FUMING, faceX: -10 }, shapes: CROSS },
    { at: 30, pose: { tall: 0.99, wide: 1.01, faceX: -4 }, shapes: { eyes: 'half', brows: 'cross' } },
  ],
  // Steam leaves the head on both sides while he stamps, and goes on over the raps.
  props: [hits, (pose, shapes, index, art) => {
    if (index < 3 || index > 27) return [];
    const crown = crownOf(pose, art), age = index % 3, puff = art.steam[age === 1 ? 'large' : 'small'];
    return [-1, 1].map(side => placed(art, puff, crown.x + side * (40 + age * 9) - puff.w / 2, crown.y - 4 - age * 10 - puff.h / 2));
  }],
};

/** Laughing: the head thrown up, and the body shaken low. */
const HAHA = { ...GLAD, mouth: 'open' };
const GIGGLE = {
  id: 'giggle',
  label: 'Giggle',
  context: 'On the screen, over other apps: a trick to be looked at. Moru laughs until the tears fly and slaps the floor.',
  frames: 24,
  airborne: true,
  durationsMs: [420, 110, 130, 90, 90, 90, 90, 90, 90, 90, 90, 80, 90, 80, 90, 80, 90, 80, 110, 160, 130, 120, 120, 600],
  keys: [
    { at: 1, pose: { tall: 0.98, faceY: 2 }, shapes: GLAD, ease: 'out' },
    { at: 2, pose: { tall: 0.96, wide: 1.02, faceY: 4 }, shapes: GLAD },
    ...[3, 7].flatMap(at => [
      { at, pose: { tall: 1.05, wide: 0.98, faceY: -6, bend: -6, cant: -4, tail: 10 }, shapes: HAHA }, { at: at + 1, pose: { tall: 0.97, wide: 1.02, faceY: -1, bend: -4, cant: -3, tail: 2 }, shapes: HAHA },
      { at: at + 2, pose: { tall: 1.05, wide: 0.98, faceY: -6, bend: 6, cant: 4, tail: 10 }, shapes: HAHA }, { at: at + 3, pose: { tall: 0.97, wide: 1.02, faceY: -1, bend: 4, cant: 3, tail: 2 }, shapes: HAHA },
    ]),
    ...[11, 13, 15].flatMap(at => [
      { at, pose: { tall: 0.98, wide: 1.02, faceX: 4, faceY: 2, bend: 6, cant: 4, leftX: -4, leftY: -22, tail: 12 }, shapes: { ...HAHA, left: 'raised' } },
      { at: at + 1, pose: { tall: 0.94, wide: 1.04, faceX: 4, faceY: 5, bend: 6, cant: 4, leftX: -4, tail: -4 }, shapes: HAHA },
    ]),
    { at: 18, pose: { tall: 1.03, faceY: -3, tail: 4 }, shapes: HAHA },
    { at: 20, pose: { tall: 0.99, tail: 2 }, shapes: GLAD },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    if (index < 5 || index > 17) return [];
    const age = (index - 5) % 4, crown = crownOf(pose, art), tear = art.tear[age ? 'large' : 'small'];
    return [-1, 1].map(side => placed(art, tear, crown.x - 6 + side * (64 + age * 6) - tear.w / 2, crown.y + 10 - age * 7 + (age > 2 ? 8 : 0)));
  }],
};

/** Round once: to the viewer, to the other side and back. */
const ROUND = (at, lift) => [
  { at, pose: { ...SQUEEZED, slide: -11, lift: lift / 2 }, shapes: HAHA },
  { at: at + 1, pose: { ...FRONT.pose, lift }, shapes: { ...HAHA, ...FRONT.shapes } },
  { at: at + 2, pose: { ...SQUEEZED, slide: -11, lift }, shapes: { ...HAHA, mirror: true } },
  { at: at + 3, pose: { ...TURNED_REST, tall: 0.96 }, shapes: { ...GLAD, mirror: true } },
  { at: at + 4, pose: { ...SQUEEZED, slide: -11, lift: lift / 2 }, shapes: { ...HAHA, mirror: true } },
  { at: at + 5, pose: { ...FRONT.pose, lift }, shapes: { ...HAHA, ...FRONT.shapes } },
];
const DIZZY = { eyes: 'crossed', mouth: 'open' };
const TWIRL = {
  id: 'twirl',
  label: 'Twirl',
  context: 'On the screen, over other apps: a trick to be looked at. Moru twirls twice, is dizzy, and flings a flipper up.',
  frames: 32,
  airborne: true,
  durationsMs: [420, 110, 80, 80, 80, 90, 80, 80, 70, 70, 70, 80, 70, 70, 80, 120, 130, 130, 130, 130, 130, 130, 130, 160, 110, 100, 260, 160, 130, 120, 120, 600],
  keys: [
    { at: 1, pose: { ...CROUCH, tail: -6 }, shapes: GLAD, ease: 'out' },
    ...ROUND(2, 10), ...ROUND(8, 14),
    { at: 14, pose: { ...SQUEEZED, slide: -11, lift: 4 }, shapes: HAHA },
    { at: 15, pose: { tall: 0.93, wide: 1.04, faceY: 3, tail: -6 }, shapes: DIZZY },
    { at: 17, pose: { tall: 0.99, bend: 12, cant: 6, faceX: 6, tail: 6 }, shapes: DIZZY },
    { at: 19, pose: { tall: 0.98, bend: -14, cant: -6, faceX: -8, tail: -4 }, shapes: DIZZY },
    { at: 21, pose: { tall: 0.99, bend: 8, cant: 4, faceX: 4, tail: 4 }, shapes: DIZZY },
    { at: 23, pose: { tall: 0.96, faceY: 3 }, shapes: BLINK },
    { at: 25, pose: SWAY_LEFT, shapes: FLUNG_RIGHT, ease: 'out' },
    { at: 27, pose: { ...SWAY_LEFT, tail: 8 }, shapes: FLUNG_RIGHT },
    { at: 29, pose: { tall: 0.99, tail: 2 }, shapes: GLAD },
    { at: 30, pose: {} },
  ],
  // Two sparks go round his head while it swims.
  props: [(pose, shapes, index, art) => {
    if (index < 15 || index > 22) return [];
    const crown = crownOf(pose, art);
    return [0, Math.PI].map((from, i) => { const turn = from + index * 0.8, spark = art.spark[i ? 'small' : 'large']; return placed(art, spark, crown.x + Math.cos(turn) * 46 - spark.w / 2, crown.y - 24 + Math.sin(turn) * 9 - spark.h / 2, { behind: Math.sin(turn) < 0 }); });
  }],
};

/** How far the ball is over the head, pose by pose: thrown up, three times off the head, then at rest on it. */
const BALL_OVER = { 5: 20, 6: 34, 7: 24, 8: 0, 9: 24, 10: 34, 11: 24, 12: 0, 13: 24, 14: 34, 15: 24, 16: 0, 17: 12, 18: 0, 19: 0, 20: 0, 21: 0, 22: 0, 23: 0, 24: 0, 25: 0, 26: 16 };
const UNDER_BALL = { tall: 0.98, wide: 1.01, faceY: -9, gazeY: -3 };
const BALL_BOUNCE = {
  id: 'ball-bounce',
  label: 'Ball bounce',
  context: 'On the screen, over other apps: a trick to be looked at. Moru heads a ball three times and holds it on its head.',
  frames: 32,
  airborne: true,
  durationsMs: [420, 110, 120, 160, 90, 70, 100, 70, 80, 70, 100, 70, 80, 70, 100, 70, 80, 90, 110, 130, 130, 130, 130, 130, 130, 160, 80, 120, 180, 130, 120, 600],
  keys: [
    { at: 1, pose: { faceX: 4, tall: 0.99 }, ease: 'out' },
    { at: 3, pose: { faceX: -6, gazeX: 5, slide: -16, rightX: 10, rightY: -20 }, shapes: { right: 'raised', flank: 'round' } },
    { at: 4, pose: { faceX: -12, faceY: -8, gazeX: 5, slide: -16, rightX: 12, rightY: -34, tall: 1.04 }, shapes: { right: 'raised', flank: 'round', mouth: 'open' } },
    { at: 5, pose: { ...UNDER_BALL, slide: -4 } },
    ...[8, 12, 16].flatMap((at, i) => [
      { at: at - 1, pose: { ...UNDER_BALL, tall: 0.95, wide: 1.03, tail: -6 } },
      { at, pose: { tall: 1.05, wide: 0.98, faceY: -7, lift: 4, tail: 10 }, shapes: i === 1 ? BLINK : { mouth: 'open' } },
      { at: at + 1, pose: { ...UNDER_BALL, tail: 4 } },
    ]),
    { at: 18, pose: { tall: 0.95, wide: 1.03, faceY: -6 } },
    { at: 20, pose: { tall: 1, bend: -6, cant: -2, faceY: -6, tail: 10 }, shapes: GLAD },
    { at: 22, pose: { tall: 1, bend: 6, cant: 2, faceY: -6, tail: -4 }, shapes: GLAD },
    { at: 24, pose: { tall: 1, bend: -4, cant: -2, faceY: -6, tail: 10 }, shapes: HAHA },
    { at: 25, pose: { tall: 0.96, wide: 1.02, faceY: -4 }, shapes: GLAD },
    { at: 26, pose: { tall: 1.05, wide: 0.98, faceY: -8, lift: 4, tail: 10 }, shapes: HAHA },
    { at: 28, pose: { tall: 1.03, faceY: -5, tail: 12 }, shapes: HAHA },
    { at: 30, pose: { tall: 0.99 } },
  ],
  // It comes up in his flipper with a spark, and goes as one.
  props: [(pose, shapes, index, art) => {
    const crown = crownOf(pose, art), middle = (sprite, x, y) => placed(art, sprite, x - sprite.w / 2, y - sprite.h / 2);
    const inHand = [226 + pose.slide + pose.rightX, 162 + pose.rightY];
    if (index === 2) return [middle(art.spark.large, 226, 122)];
    if (index === 3 || index === 4) return [middle(art.ball.first, inHand[0], inHand[1] - 22)];
    if (index === 27) return [middle(art.spark.large, crown.x, 48), middle(art.spark.small, crown.x - 26, 40), middle(art.spark.small, crown.x + 26, 40)];
    if (index === 28) return [middle(art.spark.small, crown.x, 34), middle(art.spark.small, crown.x - 38, 32), middle(art.spark.small, crown.x + 38, 32)];
    const over = BALL_OVER[index];
    if (over === undefined) return [];
    const ball = art.ball[index % 2 ? 'second' : 'first'];
    return [middle(ball, crown.x + (index === 5 ? 20 : 0), crown.y + 6 - ball.h / 2 - over)];
  }],
};

const SERENADE = {
  id: 'serenade',
  label: 'Serenade',
  context: 'On the screen, over other apps: a trick to be looked at. Moru sings, a flipper on the chest, and holds the last note long.',
  frames: 24,
  airborne: true,
  durationsMs: [420, 110, 130, 120, 140, 120, 140, 120, 140, 120, 140, 120, 140, 130, 110, 110, 110, 110, 110, 160, 130, 120, 120, 600],
  keys: [
    { at: 1, pose: { tall: 1.03, faceY: -3 }, ease: 'out' },
    ...[2, 6, 10].flatMap(at => [
      { at, pose: { tall: 1.04, wide: 0.98, bend: -8, cant: -4, faceX: -4, faceY: -7, tail: 10 }, shapes: { ...HAHA } }, { at: at + 1, pose: { tall: 0.98, bend: -4, cant: -2, faceX: -2, faceY: -3, tail: 4 }, shapes: GLAD },
      { at: at + 2, pose: { tall: 1.04, wide: 0.98, bend: 8, cant: 4, faceX: 4, faceY: -7, tail: -4 }, shapes: { ...HAHA } }, { at: at + 3, pose: { tall: 0.98, bend: 4, cant: 2, faceX: 2, faceY: -3, tail: 2 }, shapes: GLAD },
    ]),
    ...[14, 16].flatMap(at => [{ at, pose: { ...SWAY_RIGHT, slide: 0, tail: 12 }, shapes: FLUNG_LEFT }, { at: at + 1, pose: { ...SWAY_RIGHT, slide: 0, tall: 1.06, leftY: -48, tail: 8 }, shapes: FLUNG_LEFT }]),
    { at: 18, pose: { ...SWAY_RIGHT, slide: 0, tail: 12 }, shapes: FLUNG_LEFT },
    { at: 20, pose: { tall: 0.98, faceY: 1, tail: 2 }, shapes: GLAD },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => [2, 5, 8, 11, 14].flatMap((start, i) => {
    const age = index - start;
    if (age < 0 || age > 5) return [];
    const tune = art.tune[i % 2 ? 'large' : 'small'], side = i % 2 ? 1 : -1;
    return [placed(art, tune, 152 + side * (62 + age * 2) + (age % 2 ? 3 : -3) - tune.w / 2, 84 - age * 10 - tune.h / 2)];
  })],
};

/** Where the fish is, pose by pose: out of the flipper, over the head and down behind him. */
const LEAP = { 7: ['up', 212, 92], 8: ['up', 204, 58], 9: ['over', 184, 36], 10: ['over', 152, 28], 11: ['over', 118, 34], 12: ['down', 88, 62], 13: ['down', 76, 104], 14: ['down', 74, 150] };
const FLOURISH = { faceX: -18, gazeX: 5, faceY: -5, slide: -18, rightX: 10, rightY: -46, tall: 1.03, tail: 8 };
const FISH_MAGIC = {
  id: 'fish-magic',
  label: 'Fish magic',
  context: 'On the screen, over other apps: a trick to be looked at. Moru waves a flipper and a fish leaps out of it, over the head and down behind.',
  frames: 24,
  airborne: true,
  durationsMs: [420, 110, 120, 110, 110, 110, 130, 80, 80, 90, 110, 90, 80, 80, 80, 220, 260, 130, 130, 180, 140, 120, 120, 600],
  keys: [
    { at: 1, pose: { ...CROUCH, slide: -6, tail: -4 }, shapes: GLAD, ease: 'out' },
    { at: 3, pose: { ...FLOURISH, rightX: 14, rightY: -34 }, shapes: { ...GLAD, ...READY } },
    { at: 4, pose: { ...FLOURISH, rightX: 4, rightY: -44 }, shapes: { ...GLAD, ...READY } },
    { at: 5, pose: { ...FLOURISH, rightX: 14, rightY: -40 }, shapes: { ...GLAD, ...READY } },
    { at: 6, pose: { ...FLOURISH, tall: 0.98 }, shapes: { ...BLINK, ...READY } },
    { at: 7, pose: { ...FLOURISH, tall: 1.05 }, shapes: { ...READY, mouth: 'open' } },
    { at: 10, pose: { slide: -8, faceY: -12, gazeY: -3, faceX: -14, tall: 1.03, rightX: 6, rightY: -26 }, shapes: { ...READY, mouth: 'open' } },
    { at: 13, pose: { faceX: -14, gazeX: -5, faceY: -2, lean: -4 }, shapes: { mouth: 'open' } },
    { at: 14, pose: { faceX: -16, gazeX: -6, faceY: 2, lean: -6 }, shapes: { mouth: 'open' } },
    { at: 15, pose: { faceX: -16, gazeX: -6, faceY: 2, lean: -6, tail: 14 } },
    { at: 17, pose: { ...SWAY_LEFT, tail: 8 }, shapes: FLUNG_RIGHT },
    { at: 19, pose: { ...SWAY_LEFT, tail: 14 }, shapes: FLUNG_RIGHT },
    { at: 21, pose: { tall: 0.99, tail: 2 }, shapes: GLAD },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    const middle = (sprite, x, y, more) => placed(art, sprite, x - sprite.w / 2, y - sprite.h / 2, more);
    const leap = LEAP[index];
    if (leap) return [middle(art.fish[leap[0]], leap[1], leap[2], { behind: true })];
    if (index >= 3 && index <= 6) return [middle(art.spark[index % 2 ? 'small' : 'large'], 214 + (index % 2 ? 12 : -8), 104 - index * 4)];
    if (index === 15 || index === 16) return [middle(art.spark.small, 60, 150 - (index - 15) * 14), middle(art.spark.small, 78, 124 - (index - 15) * 14)];
    return [];
  }],
};

const SNIFF = { tall: 1.06, wide: 0.98, bend: -10, cant: -5, faceX: -6, faceY: -10, slide: -16, tail: 6 };
const BIG_SNEEZE = {
  id: 'big-sneeze',
  label: 'Big sneeze',
  context: 'On the screen, over other apps: a trick to be looked at. A sneeze builds up in Moru, lifts it off the floor, and leaves it as surprised as anyone.',
  frames: 24,
  airborne: true,
  durationsMs: [420, 140, 160, 130, 130, 160, 110, 110, 220, 60, 90, 90, 90, 110, 260, 160, 260, 140, 160, 160, 130, 120, 120, 600],
  keys: [
    { at: 1, pose: { faceX: 4, slide: -4 }, shapes: { eyes: 'half' }, ease: 'out' },
    { at: 3, pose: { ...SNIFF, tall: 1.03, faceY: -5 }, shapes: { eyes: 'half', mouth: 'open' } },
    { at: 4, pose: { tall: 1, faceY: -1, slide: -12 }, shapes: { eyes: 'half' } },
    { at: 6, pose: { ...SNIFF, tall: 1.05 }, shapes: { eyes: 'half', mouth: 'open' } },
    { at: 8, pose: { ...SNIFF, tall: 1.08, bend: -14 }, shapes: { ...BLINK, mouth: 'open' } },
    { at: 9, pose: { tall: 0.9, wide: 1.04, lean: 6, bend: 8, cant: 6, faceX: 4, faceY: 6, slide: -18, tail: 18, lift: 4 }, shapes: { ...BLINK, mouth: 'open' }, ease: 'out' },
    { at: 10, pose: { tall: 0.93, wide: 1.03, bend: 6, cant: 4, faceX: 2, faceY: 4, slide: -22, tail: 22, lift: 12 }, shapes: { ...BLINK, mouth: 'open' } },
    { at: 12, pose: { tall: 0.92, wide: 1.05, faceY: 4, slide: -22, tail: -8 }, shapes: BLINK },
    { at: 14, pose: { tall: 1.04, wide: 0.98, faceY: -5, slide: -20, tail: 6 }, shapes: { mouth: 'open' } },
    { at: 15, pose: { tall: 1.03, wide: 0.98, faceY: -4, slide: -20 }, shapes: BLINK },
    { at: 16, pose: { tall: 1.03, faceY: -4, slide: -20 } },
    { at: 18, pose: { tall: 0.98, faceX: -8, faceY: 3, slide: -18, tail: 6 }, shapes: { ...GLAD, brows: 'sad' } },
    { at: 20, pose: { tall: 1, faceX: -4, slide: -8, tail: 2 }, shapes: GLAD },
    { at: 22, pose: {} },
  ],
  // What flies out spreads from his mouth.
  props: [(pose, shapes, index, art) => {
    const age = index - 9;
    if (age < 0 || age > 4) return [];
    return [-0.75, -0.3, 0.1].map((turn, i) => {
      const far = 68 + age * 6, puff = i === 1 ? art.steam[age < 3 ? 'large' : 'small'] : art.spark[age < 2 ? 'large' : 'small'];
      return placed(art, puff, 150 + Math.cos(turn) * far - puff.w / 2, 158 + Math.sin(turn) * far * 1.3 - puff.h / 2);
    });
  }],
};

/** Both flippers over the eyes. */
const COVERED = { faceX: -20, faceY: 2, slide: -10, leftX: 6, leftY: -50, rightX: -32, rightY: -50, tall: 0.98 };
const BEHIND_HANDS = { left: 'raised', right: 'raised', flank: 'round' };
const HIDE_PEEK = {
  id: 'hide-peek',
  label: 'Hide and peek',
  context: 'On the screen, over other apps: a trick to be looked at. Moru hides behind its flippers, peeks past one, and is there again.',
  frames: 24,
  airborne: true,
  durationsMs: [420, 110, 100, 180, 180, 180, 110, 300, 110, 260, 110, 160, 160, 70, 110, 110, 160, 160, 130, 130, 120, 120, 120, 600],
  keys: [
    { at: 1, pose: { ...CROUCH, slide: -4 }, shapes: GLAD, ease: 'out' },
    { at: 2, pose: { ...COVERED, leftY: -28, rightY: -28 }, shapes: { ...BLINK, ...BEHIND_HANDS } },
    { at: 3, pose: COVERED, shapes: { ...BLINK, ...BEHIND_HANDS } },
    { at: 5, pose: { ...COVERED, tall: 0.96, tail: 10 }, shapes: { ...BLINK, ...BEHIND_HANDS } },
    { at: 6, pose: { ...COVERED, bend: 6, cant: 3, rightX: -8, rightY: -46 }, shapes: BEHIND_HANDS },
    { at: 7, pose: { ...COVERED, bend: 8, cant: 4, rightX: 10, rightY: -38, gazeX: 3 }, shapes: BEHIND_HANDS },
    { at: 8, pose: COVERED, shapes: { ...BLINK, ...BEHIND_HANDS } },
    { at: 9, pose: { ...COVERED, bend: -8, cant: -4, leftX: -34, leftY: -40 }, shapes: BEHIND_HANDS },
    { at: 10, pose: COVERED, shapes: { ...BLINK, ...BEHIND_HANDS } },
    { at: 12, pose: { ...COVERED, tall: 0.93, wide: 1.03, tail: -8 }, shapes: { ...BLINK, ...BEHIND_HANDS } },
    { at: 14, pose: { tall: 1.07, wide: 0.97, lift: 12, faceX: -10, faceY: -7, slide: -10, leftX: -34, leftY: -46, rightX: 14, rightY: -46, tail: 14 }, shapes: { ...HAHA, ...BEHIND_HANDS }, ease: 'out' },
    { at: 16, pose: { tall: 1.02, faceX: -10, faceY: -5, slide: -10, leftX: -34, leftY: -40, rightX: 14, rightY: -40, tail: 8 }, shapes: { ...HAHA, ...BEHIND_HANDS } },
    { at: 17, pose: { tall: 1.03, faceX: -10, faceY: -5, slide: -10, leftX: -34, leftY: -44, rightX: 14, rightY: -44, tail: 12 }, shapes: { ...HAHA, ...BEHIND_HANDS } },
    { at: 19, pose: { tall: 0.98, faceX: -4, slide: -4, tail: 4 }, shapes: GLAD },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    if (index < 13 || index > 17) return [];
    const crown = crownOf(pose, art), notice = art.notice[index < 16 ? 'large' : 'small'];
    return [placed(art, notice, crown.x - notice.w / 2, crown.y - 26)];
  }],
};

/** A drawing placed by its middle. */
const centred = (art, sprite, x, y, more) => placed(art, sprite, x - sprite.w / 2, y - sprite.h / 2, more);
const STEADY = [420, 110, 110, 110, 110, 110, 110, 110, 110, 110, 110, 110, 110, 110, 110, 110, 110, 110, 110, 110, 110, 110, 120, 600];
/** The pace of a clip of 24 poses, but for the poses named. */
const paced = slower => STEADY.map((time, index) => slower[index] ?? time);

/** Where the boxes lie on his head: the pose each lands at. */
const BOX_LANDS = [3, 7, 11];
const UNDER_LOAD = [{ tall: 0.96, wide: 1.02 }, { tall: 0.92, wide: 1.04, bulge: 0.04 }, { tall: 0.87, wide: 1.06, bulge: 0.08 }];
const WEIGHED_DOWN = {
  id: 'weighed-down',
  label: 'Weighed down',
  context: 'On the screen, over other apps: macOS says that memory runs low. Box after box lands on Moru until it is pressed flat; pose 17 is held. It never plays for memory that is only used.',
  frames: 24,
  airborne: true,
  durationsMs: paced({ 2: 90, 3: 80, 4: 150, 5: 160, 6: 90, 7: 80, 8: 150, 9: 160, 10: 90, 11: 80, 12: 170, 13: 200, 14: 160, 15: 160, 16: 420, 17: 160 }),
  keys: [
    { at: 1, pose: { faceY: -6, gazeY: -3, tall: 1.02 }, ease: 'out' },
    ...BOX_LANDS.flatMap((at, i) => [
      { at, pose: { ...UNDER_LOAD[i], faceY: 4, tail: 14 - i * 2 }, shapes: BLINK },
      { at: at + 1, pose: { ...UNDER_LOAD[i], tall: UNDER_LOAD[i].tall + 0.02, faceY: 2 }, shapes: i ? { brows: 'sad', mouth: 'open' } : { mouth: 'open' } },
      { at: at + 2, pose: { ...UNDER_LOAD[i], faceY: i < 2 ? -3 : 4, gazeY: i < 2 ? -3 : 0 }, shapes: i ? { brows: 'sad' } : {} },
    ]),
    { at: 14, pose: { ...UNDER_LOAD[2], faceY: 5, bend: -4 }, shapes: { ...EFFORT, brows: 'sad' } },
    { at: 15, pose: { ...UNDER_LOAD[2], faceY: 5, bend: 4 }, shapes: { ...EFFORT, brows: 'sad' } },
    { at: 16, pose: { ...UNDER_LOAD[2], faceY: 5 }, shapes: { brows: 'sad', mouth: 'sorry' } },
    { at: 17, pose: { ...UNDER_LOAD[2], tall: 0.84, faceY: 6 }, shapes: { ...EFFORT, brows: 'sad' } },
    { at: 18, pose: { tall: 1.06, wide: 0.97, lift: 10, faceY: -5, tail: 12 }, shapes: { mouth: 'open' }, ease: 'out' },
    { at: 20, pose: { tall: 0.96, wide: 1.03, faceY: 2 }, shapes: BLINK },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    if (index > 20) return [];
    const crown = crownOf(pose, art), each = art.box.h - RING, thrown = Math.max(0, index - 17);
    return BOX_LANDS.flatMap((lands, i) => {
      if (index < lands - 1) return [];
      const falls = index < lands ? 24 : 0, side = i % 2 ? 1 : -1, sway = pose.bend * (i + 1) * 0.6 + (i % 2 ? 4 : -4);
      if (thrown === 0) return [placed(art, art.box, crown.x + sway - art.box.w / 2, Math.max(6, crown.y + 4 - each * (i + 1) - RING - falls))];
      return thrown < 3 ? [centred(art, art.spark[thrown === 1 ? 'large' : 'small'], crown.x + side * (18 + thrown * 16) * (i ? 1 : 0.4), 60 - i * 14 - thrown * 4)] : [];
    });
  }, (pose, shapes, index, art) => index >= 12 && index <= 17 ? [placed(art, art.tear[index % 2 ? 'large' : 'small'], 214, 104 + (index % 3) * 8), placed(art, art.tear[index % 2 ? 'small' : 'large'], 78, 108 + ((index + 1) % 3) * 8)] : []],
};

const PANTS = { tall: 0.9, wide: 1.05, bulge: 0.06, faceX: -12, faceY: 5, slide: -10 };
const HOT = { eyes: 'half', brows: 'sad', mouth: 'open' };
const FANS = { ...HOT, right: 'raised', flank: 'round' };
const OVERHEATED = {
  id: 'overheated',
  label: 'Overheated',
  context: 'On the screen, over other apps: macOS slows the Mac because of the heat. Moru melts down, pants and fans itself; poses 7 to 18 loop.',
  frames: 24,
  airborne: true,
  durationsMs: paced({ 1: 140, 2: 160, 3: 180, 4: 160 }),
  keys: [
    { at: 1, pose: { tall: 0.98, faceY: 2 }, shapes: { eyes: 'half' }, ease: 'out' },
    { at: 3, pose: { ...PANTS, tall: 0.94, faceX: -6, slide: -5 }, shapes: { eyes: 'half', mouth: 'open' } },
    { at: 5, pose: PANTS, shapes: HOT },
    ...[6, 10, 14].flatMap(at => [
      { at, pose: { ...PANTS, rightX: 8, rightY: -34, tail: -6 }, shapes: FANS }, { at: at + 1, pose: { ...PANTS, tall: 0.92, rightX: 14, rightY: -44, tail: -4 }, shapes: FANS },
      { at: at + 2, pose: { ...PANTS, rightX: 8, rightY: -34, tail: -6 }, shapes: { ...FANS, eyes: 'squint' } }, { at: at + 3, pose: { ...PANTS, tall: 0.92, rightX: 14, rightY: -24, tail: -8 }, shapes: FANS },
    ]),
    { at: 19, pose: { ...PANTS, tall: 0.95 }, shapes: HOT },
    { at: 21, pose: { tall: 0.99 }, shapes: { eyes: 'half' } },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    if (index < 4 || index > 19) return [];
    const crown = crownOf(pose, art), age = (index + 2) % 4;
    return [
      ...[-1, 0, 1].map(side => centred(art, art.steam[(age + side + 4) % 4 < 2 ? 'small' : 'large'], crown.x + side * 30 + (age % 2 ? 3 : -3), crown.y - 18 - ((age + side + 4) % 4) * 12 + Math.abs(side) * 8)),
      placed(art, art.tear.large, 74 - age, 116 + age * 9), placed(art, art.tear[age ? 'large' : 'small'], 150, 118 + age * 2, { underPaws: true }),
    ];
  }],
};

/** The boxes that wall him in, in the order they land: column, and how high in it. */
const WALL = [[84, 0], [214, 0], [100, 1], [198, 1], [124, 0], [174, 0], [86, 2], [212, 2]];
const BOXED_IN = {
  id: 'boxed-in',
  label: 'Boxed in',
  context: 'On the screen, over other apps: the disk is nearly full and nothing is left that Atlas may clear. Boxes pile up round Moru until only its eyes look out; pose 17 is held.',
  frames: 24,
  airborne: true,
  durationsMs: paced({ 14: 200, 15: 180, 16: 420, 17: 180, 18: 130 }),
  keys: [
    { at: 1, pose: { faceX: -8, gazeX: -4 }, ease: 'out' },
    { at: 3, pose: { faceX: -10, gazeX: -5, faceY: 2, tail: 6 } },
    { at: 5, pose: { faceX: 6, gazeX: 5, faceY: 2, wide: 0.96, tall: 1.02 }, shapes: { mouth: 'open' } },
    { at: 7, pose: { faceX: -10, gazeX: -5, wide: 0.94, tall: 1.04, faceY: -2 }, shapes: { brows: 'sad' } },
    { at: 9, pose: { faceX: 4, gazeX: 5, wide: 0.92, tall: 1.05, faceY: -4 }, shapes: { brows: 'sad' } },
    { at: 11, pose: { faceX: -4, faceY: -5, wide: 0.92, tall: 1.06 }, shapes: { brows: 'sad' } },
    { at: 13, pose: { faceX: -4, faceY: -5, wide: 0.92, tall: 1.06 }, shapes: { ...BLINK, brows: 'sad' } },
    { at: 14, pose: { faceX: -10, gazeX: -5, faceY: -5, wide: 0.92, tall: 1.06 }, shapes: { brows: 'sad' } },
    { at: 15, pose: { faceX: 4, gazeX: 5, faceY: -5, wide: 0.92, tall: 1.06 }, shapes: { brows: 'sad' } },
    { at: 16, pose: { faceX: -4, faceY: -5, wide: 0.92, tall: 1.06 }, shapes: { brows: 'sad' } },
    { at: 18, pose: { faceX: -4, faceY: -4, tall: 0.96 }, shapes: BLINK },
    { at: 19, pose: { tall: 1.05, wide: 0.97, lift: 8, faceY: -5, tail: 10 }, shapes: { mouth: 'open' } },
    { at: 21, pose: { tall: 0.98 } },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => WALL.flatMap(([x, high], i) => {
    const lands = 2 + Math.round(i * 1.4), each = art.box.h - RING;
    if (index < lands - 1) return [];
    if (index < 19) return [centred(art, art.box, x, art.rig.ground - RING + 2 - each * (high + 0.5) - (index < lands ? 30 : 0))];
    return index < 21 ? [centred(art, art.spark[index === 19 ? 'large' : 'small'], x + (x > 146 ? 1 : -1) * (index - 18) * 6, 176 - high * 26)] : [];
  })],
};

const RUNS_HARD = { lean: 8, faceX: 2, faceY: -2, slide: 8 };
const RACING = {
  id: 'racing',
  label: 'Racing',
  context: 'On the screen, over other apps: the processor has been full for minutes with no agent at work. Moru runs on the spot and gets nowhere; poses 4 to 15 loop.',
  frames: 24,
  airborne: true,
  durationsMs: paced({ 3: 70, 4: 70, 5: 70, 6: 70, 7: 70, 8: 70, 9: 70, 10: 70, 11: 70, 12: 70, 13: 70, 14: 70, 17: 200, 18: 200 }),
  keys: [
    { at: 1, pose: { ...CROUCH, tail: -6 }, shapes: { brows: 'cross' }, ease: 'out' },
    ...[2, 6, 10].flatMap((at, i) => {
      const face = i < 2 ? { brows: 'cross', ...(i ? { mouth: 'open' } : {}) } : { ...EFFORT, brows: 'sad' };
      return [
        { at, pose: { ...RUNS_HARD, lift: 8, tall: 1.03, leftX: 14, leftY: 2, rightX: 10, rightY: -14, tail: 10 }, shapes: { ...face, left: 'raised', right: 'raised' } },
        { at: at + 1, pose: { ...RUNS_HARD, lift: 2, tall: 0.97, leftX: 4, rightX: 2, tail: 0 }, shapes: { ...face, left: 'raised', right: 'raised' } },
        { at: at + 2, pose: { ...RUNS_HARD, lift: 8, tall: 1.03, leftX: -8, leftY: -14, rightX: -12, rightY: 2, tail: 10 }, shapes: { ...face, left: 'raised', right: 'raised' } },
        { at: at + 3, pose: { ...RUNS_HARD, lift: 2, tall: 0.97, leftX: 2, rightX: 0, tail: 0 }, shapes: { ...face, left: 'raised', right: 'raised' } },
      ];
    }),
    { at: 15, pose: { tall: 0.9, wide: 1.05, faceY: 5, tail: -8 }, shapes: { ...EFFORT, brows: 'sad' } },
    { at: 17, pose: { tall: 0.94, wide: 1.03, faceY: 3, tail: -6 }, shapes: { ...EFFORT, brows: 'sad' } },
    { at: 18, pose: { tall: 0.9, wide: 1.05, faceY: 5, tail: -8 }, shapes: { eyes: 'half', brows: 'sad', mouth: 'open' } },
    { at: 20, pose: { tall: 0.96, faceY: 2 }, shapes: { eyes: 'half' } },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    if (index < 3 || index > 14) return [];
    const age = index % 3;
    return [
      centred(art, art.steam[age === 1 ? 'large' : 'small'], 62 - age * 12, 190 - age * 8), centred(art, art.puff[age ? 'small' : 'large'], 40 - age * 6, 178 - age * 10),
      placed(art, art.tear.large, 92 - age * 12, 80 - age * 4),
    ];
  }],
};

/** How far each sheet is from the middle over his head, pose by pose. */
const APART = { 3: 60, 4: 50, 5: 36, 6: 22, 7: 32, 8: 44, 9: 34, 10: 22, 11: 34, 12: 42, 13: 40, 14: 40, 15: 40, 16: 40, 17: 40, 18: 42, 19: 50 };
const LOOKS_UP = { tall: 0.98, faceY: -8, gazeY: -3 };
const CLASH = {
  id: 'clash',
  label: 'Clash',
  context: 'On the screen, over other apps: Git stopped a merge because two sides changed the same lines. Two sheets knock together over Moru, who ducks and looks from one to the other; pose 17 is held.',
  frames: 24,
  airborne: true,
  durationsMs: paced({ 5: 80, 6: 160, 7: 90, 9: 80, 10: 180, 13: 220, 14: 200, 15: 200, 16: 420 }),
  keys: [
    { at: 1, pose: { faceY: -4 }, ease: 'out' },
    { at: 3, pose: { ...LOOKS_UP, faceX: -8, gazeX: -4 } },
    { at: 5, pose: LOOKS_UP, shapes: { mouth: 'open' } },
    ...[6, 10].flatMap(at => [
      { at, pose: { tall: 0.91, wide: 1.05, faceY: 4, tail: 14 }, shapes: { ...BLINK, brows: 'sad' } },
      { at: at + 1, pose: { tall: 0.94, wide: 1.03, faceY: 2, tail: 4 }, shapes: { ...BLINK, brows: 'sad' } },
    ]),
    { at: 8, pose: { ...LOOKS_UP, tall: 0.96 }, shapes: { brows: 'sad' } },
    { at: 13, pose: { ...LOOKS_UP, tall: 0.96, faceX: -10, gazeX: -5, bend: -4 }, shapes: { brows: 'sad' } },
    { at: 15, pose: { ...LOOKS_UP, tall: 0.96, faceX: 6, gazeX: 5, bend: 4 }, shapes: { brows: 'sad' } },
    { at: 16, pose: { tall: 0.96, faceY: -2 }, shapes: { brows: 'sad', mouth: 'sorry' } },
    { at: 18, pose: { tall: 0.97, faceY: -2 }, shapes: { ...BLINK, brows: 'sad' } },
    { at: 21, pose: { tall: 0.99 } },
    { at: 22, pose: {} },
  ].sort((a, b) => a.at - b.at),
  props: [(pose, shapes, index, art) => {
    const apart = APART[index];
    if (apart === undefined) return [];
    const hit = index === 6 || index === 10, high = 44 + (hit ? -2 : index % 2 ? 2 : 0);
    return [
      centred(art, art.sheets.first, 152 - apart, high), centred(art, art.sheets.second, 152 + apart, high),
      ...(hit ? [centred(art, art.spark.large, 152, 18), centred(art, art.spark.small, 132, 14), centred(art, art.spark.small, 172, 14)] : []),
    ];
  }],
};

/** Where the lens is over the little map, pose by pose. */
const LENS_AT = { 5: [108, 52], 6: [112, 46], 7: [118, 42], 8: [134, 50], 9: [148, 56], 10: [156, 54], 11: [172, 48], 12: [186, 40], 13: [192, 38], 14: [192, 38], 15: [192, 40], 16: [192, 38], 17: [192, 38], 18: [196, 44] };
const MAP_INSPECT = {
  id: 'map-inspect',
  label: 'Map inspect',
  context: 'On the screen, over other apps: a check of the map found concepts to look at again. Moru goes over a little map with a lens and stops at the last concept; pose 17 is held. It does not say that the concept is wrong.',
  frames: 24,
  airborne: true,
  durationsMs: paced({ 7: 220, 10: 220, 13: 160, 14: 200, 15: 160, 16: 420 }),
  keys: [
    { at: 1, pose: { ...CROUCH }, shapes: GLAD, ease: 'out' },
    { at: 3, pose: { ...LOOKS_UP, faceX: -8 } },
    { at: 5, pose: { ...LOOKS_UP, faceX: -14, gazeX: -5, bend: -6 } },
    { at: 7, pose: { ...LOOKS_UP, faceX: -14, gazeX: -5, bend: -6, tail: 8 }, shapes: { eyes: 'half' } },
    { at: 10, pose: { ...LOOKS_UP, faceX: -2, tail: 2 }, shapes: { eyes: 'half' } },
    { at: 13, pose: { ...LOOKS_UP, faceX: 6, gazeX: 5, bend: 6 } },
    { at: 14, pose: { ...LOOKS_UP, tall: 1.03, faceX: 6, gazeX: 5, bend: 6, tail: 14 }, shapes: { mouth: 'open' } },
    { at: 16, pose: { ...LOOKS_UP, faceX: 0, faceY: -4, gazeY: 0, bend: 4, tail: 8 }, shapes: { mouth: 'open' } },
    { at: 18, pose: { faceY: -3, tail: 6 }, shapes: GLAD },
    { at: 21, pose: { tall: 0.99, tail: 2 }, shapes: GLAD },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    if (index < 3 || index > 19) return [];
    const at = LENS_AT[index], isShown = index > 3 && index < 19;
    return [
      ...(isShown ? [centred(art, art.littleMap, 152, 50)] : [centred(art, art.spark.large, 120, 50), centred(art, art.spark.small, 184, 44)]),
      ...(at ? [centred(art, art.lens, at[0] + 8, at[1] + 6)] : []),
      ...(index >= 14 && index <= 17 ? [centred(art, art.notice[index % 2 ? 'small' : 'large'], 186, 14)] : []),
    ];
  }],
};

/** Both flippers up under something held over the belly, toward the viewer. */
const HOLDS = { faceX: -18, faceY: -11, slide: -8, leftX: 0, leftY: -20, rightX: -14, rightY: -20, tall: 1.03 };
const IN_HANDS = { left: 'raised', right: 'raised', flank: 'round' };
const LETTER = {
  id: 'letter',
  label: 'Letter',
  context: 'On the screen, over other apps: something was written that waits to be read. Moru brings a letter and holds it out; pose 13 is held.',
  frames: 24,
  airborne: true,
  durationsMs: paced({ 5: 90, 6: 90, 12: 420 }),
  keys: [
    { at: 1, pose: { ...CROUCH, slide: -4 }, shapes: GLAD, ease: 'out' },
    { at: 3, pose: { ...HOLDS, tall: 0.98, faceY: -7 }, shapes: { ...GLAD, ...IN_HANDS } },
    { at: 5, pose: { ...HOLDS, tall: 1.06, lift: 8, tail: 12 }, shapes: { ...GLAD, mouth: 'open', ...IN_HANDS } },
    { at: 7, pose: { ...HOLDS, tall: 0.99, faceY: -8, tail: 2 }, shapes: { ...GLAD, ...IN_HANDS } },
    { at: 9, pose: { ...HOLDS, bend: -6, cant: -3, tail: 12 }, shapes: { ...GLAD, mouth: 'open', ...IN_HANDS } },
    { at: 11, pose: { ...HOLDS, bend: 4, cant: 2, tail: 2 }, shapes: { ...GLAD, mouth: 'open', ...IN_HANDS } },
    { at: 12, pose: { ...HOLDS, tail: 8 }, shapes: { mouth: 'open', ...IN_HANDS } },
    { at: 14, pose: { ...HOLDS, tail: 12 }, shapes: { ...BLINK, ...IN_HANDS } },
    { at: 16, pose: { ...HOLDS, bend: 6, cant: 3, tail: 2 }, shapes: { ...GLAD, ...IN_HANDS } },
    { at: 19, pose: { ...HOLDS, tall: 0.98, tail: 6 }, shapes: { ...GLAD, ...IN_HANDS } },
    { at: 21, pose: { tall: 0.99, slide: -2 }, shapes: GLAD },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    if (index < 3 || index > 19) return [];
    return [centred(art, art.envelope, 158 + pose.slide, 188 + pose.leftY - pose.lift)];
  }],
};

const LOW_BATTERY = {
  id: 'low-battery',
  label: 'Low battery',
  context: 'On the screen, over other apps: most of a plan is used. The battery over Moru runs down and Moru with it; pose 17 is held. It never plays for a plan that can no longer be read.',
  frames: 24,
  airborne: true,
  durationsMs: paced({ 3: 160, 5: 160, 7: 160, 9: 160, 13: 180, 14: 180, 15: 180, 16: 420 }),
  keys: [
    { at: 1, pose: { faceY: -4 }, ease: 'out' },
    { at: 3, pose: LOOKS_UP },
    { at: 6, pose: { ...LOOKS_UP, tall: 0.97 } },
    { at: 8, pose: { tall: 0.95, wide: 1.02, faceY: -2, tail: -4 }, shapes: { eyes: 'half' } },
    { at: 11, pose: { tall: 0.89, wide: 1.05, faceY: 4, tail: -10 }, shapes: { eyes: 'half', brows: 'sad' } },
    { at: 13, pose: { tall: 0.86, wide: 1.06, faceY: 8, tail: -12 }, shapes: { ...BLINK, brows: 'sad' } },
    { at: 14, pose: { tall: 0.9, wide: 1.05, faceY: 3, tail: -10 }, shapes: { eyes: 'half', brows: 'sad', mouth: 'open' } },
    { at: 16, pose: { tall: 0.87, wide: 1.06, faceY: 6, tail: -12 }, shapes: { eyes: 'half', brows: 'sad', mouth: 'sorry' } },
    { at: 18, pose: { tall: 0.88, wide: 1.05, faceY: 6, tail: -10 }, shapes: { ...BLINK, brows: 'sad' } },
    { at: 21, pose: { tall: 0.97 }, shapes: { eyes: 'half' } },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    if (index < 2 || index > 20) return [];
    const full = index < 4 ? 4 : index < 6 ? 3 : index < 8 ? 2 : index < 11 || index % 2 ? 1 : 0;
    return [centred(art, art.battery[`full${full}`], 154, 46)];
  }],
};

const RECHARGED = {
  id: 'recharged',
  label: 'Recharged',
  context: 'On the screen, over other apps: a plan that was used up starts anew. The battery over Moru fills and Moru leaps; pose 19 is held.',
  frames: 24,
  airborne: true,
  durationsMs: paced({ 2: 160, 5: 130, 7: 130, 9: 130, 18: 420 }),
  keys: [
    { at: 1, pose: { tall: 0.92, wide: 1.04, faceY: 5, tail: -8 }, shapes: { eyes: 'half' }, ease: 'out' },
    { at: 3, pose: { tall: 0.92, wide: 1.04, faceY: 1, tail: -4 }, shapes: { eyes: 'half' } },
    { at: 5, pose: { ...LOOKS_UP, tall: 0.96 } },
    { at: 8, pose: { ...LOOKS_UP, tall: 1.01, tail: 6 }, shapes: { mouth: 'open' } },
    { at: 10, pose: { ...CROUCH, tail: -6 }, shapes: GLAD },
    { at: 12, pose: { tall: 1.05, wide: 0.97, lift: 16, faceY: -5, tail: 12, ...FLAP_UP }, shapes: FLAPPING },
    { at: 14, pose: { ...CROUCH, tail: -4 }, shapes: GLAD },
    { at: 16, pose: { tall: 1.05, wide: 0.97, lift: 12, faceY: -5, tail: 12, ...FLAP_UP }, shapes: FLAPPING },
    { at: 18, pose: { tall: 1.02, faceY: -3, tail: 10 }, shapes: HAHA },
    { at: 20, pose: { tall: 0.99, tail: 4 }, shapes: GLAD },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    if (index < 2 || index > 20) return [];
    const full = index < 4 ? 0 : index < 6 ? 1 : index < 8 ? 2 : index < 10 ? 3 : 4, high = 40 - pose.lift / 3;
    return [centred(art, art.battery[`full${full}`], 154, high), ...(index >= 10 && index < 19 ? [-1, 1].map(side => centred(art, art.spark[(index + side) % 4 < 2 ? 'small' : 'large'], 154 + side * 46, high)) : [])];
  }],
};

const SWEEP_LEFT = { faceX: -14, gazeX: -3, faceY: 1, slide: -14, rightX: 0, rightY: -28, lean: -6, bend: -4 };
const SWEEP_RIGHT = { ...SWEEP_LEFT, rightX: 14, rightY: -28, lean: 4, bend: 4, tail: 8 };
const SWEEP = {
  id: 'sweep',
  label: 'Sweep',
  context: 'On the screen, over other apps: Atlas cleared build output by itself. Moru sweeps, and the floor shines; pose 19 is held.',
  frames: 24,
  airborne: true,
  durationsMs: paced({ 18: 420 }),
  keys: [
    { at: 1, pose: { slide: -6 }, shapes: GLAD, ease: 'out' },
    ...[3, 7, 11].flatMap((at, i) => [
      { at, pose: SWEEP_RIGHT, shapes: { ...READY, ...(i === 1 ? GLAD : {}) } }, { at: at + 1, pose: SWEEP_LEFT, shapes: { ...READY, ...(i === 1 ? GLAD : {}) } },
      { at: at + 2, pose: SWEEP_RIGHT, shapes: { ...READY, ...(i === 1 ? HAHA : {}) } }, { at: at + 3, pose: SWEEP_LEFT, shapes: { ...READY, ...(i === 1 ? HAHA : {}) } },
    ]),
    { at: 16, pose: { ...SWEEP_RIGHT, tall: 1.04, faceY: -5, tail: 12 }, shapes: { ...HAHA, ...READY } },
    { at: 18, pose: { ...SWEEP_RIGHT, tall: 1.02, faceY: -4, tail: 8 }, shapes: { ...HAHA, ...READY } },
    { at: 20, pose: { slide: -6, tail: 4 }, shapes: GLAD },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    if (index < 3 || index > 19) return [];
    const isRight = pose.rightX > 7, broom = art.broom[isRight ? 'right' : 'left'], x = 198 + pose.slide + pose.rightX;
    const dust = index < 15 ? [0, 1, 2].map(i => centred(art, art.puff[(index + i) % 2 ? 'small' : 'large'], (isRight ? 222 : 150) + (i - 1) * 12, 192 - i * 7 - (index % 3) * 4)) : [];
    const shine = index >= 16 ? [[60, 70], [104, 48], [206, 58]].map(([left, top], i) => centred(art, art.spark[(index + i) % 2 ? 'small' : 'large'], left, top)) : [];
    return [placed(art, broom, isRight ? x - 6 : x + 10 - broom.w, art.rig.ground - broom.h, { underPaws: true }), ...dust, ...shine];
  }],
};

const GEAR_STUCK = {
  id: 'gear-stuck',
  label: 'Gear stuck',
  context: 'On the screen, over other apps: something that runs by a schedule, or a check, stopped with an error. The gear over Moru jams and breaks; pose 17 is held.',
  frames: 24,
  airborne: true,
  durationsMs: paced({ 9: 90, 10: 180, 14: 200, 15: 200, 16: 420 }),
  keys: [
    { at: 1, pose: { faceY: -4 }, ease: 'out' },
    { at: 3, pose: LOOKS_UP, shapes: GLAD },
    { at: 7, pose: { ...LOOKS_UP, tail: 8 }, shapes: GLAD },
    { at: 8, pose: LOOKS_UP },
    { at: 10, pose: { tall: 0.91, wide: 1.05, faceY: 3, tail: 14 }, shapes: { ...BLINK, mouth: 'open' } },
    { at: 12, pose: { tall: 1.03, faceY: -8, tail: 4 }, shapes: { mouth: 'open' } },
    { at: 14, pose: { ...LOOKS_UP, faceX: -8, gazeX: -5 }, shapes: { brows: 'sad' } },
    { at: 15, pose: { ...LOOKS_UP, faceX: 4, gazeX: 5 }, shapes: { brows: 'sad' } },
    { at: 16, pose: { tall: 0.95, faceY: 0, tail: -6 }, shapes: { brows: 'sad', mouth: 'sorry' } },
    { at: 18, pose: { tall: 0.95, faceY: 1, tail: -6 }, shapes: { ...BLINK, brows: 'sad' } },
    { at: 21, pose: { tall: 0.99 } },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    if (index < 2 || index > 20) return [];
    if (index < 9) return [centred(art, art.gear[index % 2 ? 'second' : 'first'], 154, 46)];
    if (index === 9) return [centred(art, art.gear.first, 158, 44)];
    const apart = Math.min(28, 14 + (index - 10) * 5), falls = Math.min(8, (index - 10) * 3);
    return [
      centred(art, art.gearBroken.left, 154 - apart, 46 + falls), centred(art, art.gearBroken.right, 154 + apart, 46 + falls),
      ...(index < 13 ? [centred(art, art.spark[index === 10 ? 'large' : 'small'], 154, 26), centred(art, art.steam.small, 154, 50 - (index - 10) * 8)] : []),
    ];
  }],
};

const PUZZLED = {
  id: 'puzzled',
  label: 'Puzzled',
  context: 'On the screen, over other apps: a session asks a question. A question mark stands over Moru, who tips its head one way and the other; pose 13 is held.',
  frames: 24,
  airborne: true,
  durationsMs: paced({ 5: 200, 6: 180, 9: 200, 10: 180, 12: 420 }),
  keys: [
    { at: 1, pose: { ...CROUCH }, ease: 'out' },
    { at: 3, pose: { tall: 1.03, faceY: -5, tail: 10 }, shapes: { mouth: 'open' } },
    { at: 5, pose: { bend: -12, cant: -6, faceX: -8, faceY: -3, tail: 4 } },
    { at: 6, pose: { bend: -12, cant: -6, faceX: -8, faceY: -3, tail: 4 }, shapes: BLINK },
    { at: 9, pose: { bend: 12, cant: 6, faceX: 4, faceY: -3, tail: 12 } },
    { at: 10, pose: { bend: 12, cant: 6, faceX: 4, faceY: -3, tail: 12 }, shapes: { mouth: 'open' } },
    { at: 12, pose: { bend: 6, cant: 3, faceY: -5, tail: 8 }, shapes: { mouth: 'open' } },
    { at: 15, pose: { bend: -6, cant: -3, faceY: -5, tail: 2 } },
    { at: 18, pose: { faceY: -4, tail: 8 }, shapes: BLINK },
    { at: 21, pose: { tall: 0.99, tail: 2 } },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    if (index < 3 || index > 19) return [];
    const crown = crownOf(pose, art), bounce = [0, 4, 6, 4][index % 4];
    return [centred(art, art.question, crown.x + pose.bend * 0.8, crown.y - 30 - bounce)];
  }],
};

const ASK_LEAVE = {
  id: 'ask-leave',
  label: 'Ask leave',
  context: 'On the screen, over other apps: a session waits for an approval. Moru holds up a sheet with a box nobody ticked and shakes it; pose 17 is held. It never ticks the box.',
  frames: 24,
  airborne: true,
  durationsMs: paced({ 6: 160, 8: 90, 9: 90, 10: 90, 11: 90, 16: 420 }),
  keys: [
    { at: 1, pose: { ...CROUCH, slide: -4 }, ease: 'out' },
    { at: 3, pose: { ...HOLDS, tall: 0.98, faceY: -7 }, shapes: IN_HANDS },
    { at: 5, pose: { ...HOLDS, tall: 1.05, tail: 10 }, shapes: { mouth: 'open', ...IN_HANDS } },
    { at: 7, pose: HOLDS, shapes: IN_HANDS },
    ...[8, 10].flatMap(at => [{ at, pose: { ...HOLDS, tall: 1.05, leftY: -28, rightY: -28 }, shapes: { mouth: 'open', ...IN_HANDS } }, { at: at + 1, pose: { ...HOLDS, tall: 1, faceY: -8, leftY: -18, rightY: -18 }, shapes: IN_HANDS }]),
    { at: 13, pose: { ...HOLDS, bend: -6, cant: -3, tail: 10 }, shapes: { brows: 'sad', mouth: 'open', ...IN_HANDS } },
    { at: 16, pose: { ...HOLDS, tail: 4 }, shapes: { brows: 'sad', mouth: 'open', ...IN_HANDS } },
    { at: 18, pose: { ...HOLDS, tail: 8 }, shapes: { ...BLINK, brows: 'sad', ...IN_HANDS } },
    { at: 20, pose: { ...HOLDS, tall: 1, faceY: -7, slide: -5 }, shapes: IN_HANDS },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    if (index < 3 || index > 20) return [];
    return [centred(art, art.request, 158 + pose.slide, 188 + pose.leftY - pose.lift)];
  }],
};

const PARCEL = {
  id: 'parcel',
  label: 'Parcel',
  context: 'On the screen, over other apps: a new version of Atlas is installed and comes with a restart. Moru carries a parcel in on its head and sparks fly out of it; pose 17 is held.',
  frames: 24,
  airborne: true,
  durationsMs: paced({ 16: 420 }),
  keys: [
    { at: 1, pose: { ...CROUCH, faceY: -4 }, shapes: GLAD, ease: 'out' },
    { at: 3, pose: { tall: 0.96, wide: 1.02, faceY: -4 }, shapes: GLAD },
    ...[5, 7].flatMap(at => [{ at, pose: { tall: 1, bend: at === 5 ? -8 : 8, cant: at === 5 ? -3 : 3, faceY: -3, tail: 10 }, shapes: GLAD }, { at: at + 1, pose: { tall: 0.96, wide: 1.02, faceY: -1 }, shapes: GLAD }]),
    { at: 9, pose: { tall: 0.94, wide: 1.03, faceY: -6 }, shapes: { mouth: 'open' } },
    { at: 10, pose: { tall: 1.03, wide: 0.98, faceY: -9, tail: 14 }, shapes: { mouth: 'open' } },
    { at: 13, pose: { tall: 1.01, faceY: -7, bend: -4, tail: 4 }, shapes: HAHA },
    { at: 16, pose: { tall: 1.01, faceY: -6, tail: 10 }, shapes: HAHA },
    { at: 19, pose: { tall: 0.98, faceY: -3, tail: 4 }, shapes: GLAD },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    if (index < 3 || index > 19) return [];
    const crown = crownOf(pose, art), top = crown.y + 5 - art.crate.h;
    const out = [placed(art, art.crate, crown.x - art.crate.w / 2, top)];
    if (index >= 10 && index <= 18) for (const [i, side] of [-1, 0, 1].entries()) { const age = (index + i) % 4; out.push(centred(art, art[i === 1 ? 'heart' : 'spark'][age % 3 ? 'large' : 'small'], crown.x + side * (22 + age * 5), Math.max(18, top - 6 - age * 5))); }
    return out;
  }],
};

const STARTLED = {
  id: 'startled',
  label: 'Startled',
  context: 'On the screen, over other apps: something about the Mac goes too far. Moru jumps, all its flippers out, and looks about.',
  frames: 24,
  airborne: true,
  durationsMs: paced({ 1: 80, 2: 70, 3: 70, 4: 90, 5: 90, 6: 70, 7: 100, 10: 60, 11: 60, 12: 60, 13: 60, 14: 60, 15: 60 }),
  keys: [
    { at: 1, pose: { tall: 0.92, wide: 1.04, faceY: 2 }, ease: 'out' },
    { at: 2, pose: { tall: 1.06, wide: 0.95, lift: 12, faceY: -7, tail: 20, leftX: -6, leftY: -8, rightX: 6, rightY: -8 }, shapes: { mouth: 'open', left: 'rest', right: 'rest' } },
    { at: 4, pose: { tall: 1.08, wide: 0.94, lift: 20, faceY: -8, tail: 24, leftX: -8, leftY: -10, rightX: 8, rightY: -10 }, shapes: { mouth: 'open', left: 'rest', right: 'rest' } },
    { at: 5, pose: { tall: 1.08, wide: 0.94, lift: 16, faceY: -7, tail: 20, leftX: -6, leftY: -8, rightX: 6, rightY: -8 }, shapes: { mouth: 'open', left: 'rest', right: 'rest' } },
    { at: 7, pose: { tall: 0.9, wide: 1.06, faceY: 3, tail: -6 }, shapes: { ...BLINK, mouth: 'open' } },
    { at: 9, pose: { tall: 1.05, wide: 0.97, faceY: -6, tail: 16 }, shapes: { mouth: 'open' } },
    ...[10, 12, 14].flatMap(at => [{ at, pose: { tall: 1.05, wide: 0.97, slide: -4, faceX: -4, faceY: -6, tail: 16 }, shapes: { brows: 'sad', mouth: 'open' } }, { at: at + 1, pose: { tall: 1.05, wide: 0.97, slide: 4, faceX: 2, faceY: -6, tail: 14 }, shapes: { brows: 'sad', mouth: 'open' } }]),
    { at: 16, pose: { tall: 1.03, wide: 0.98, faceX: -10, gazeX: -5, faceY: -5 }, shapes: { brows: 'sad', mouth: 'open' } },
    { at: 18, pose: { tall: 1.03, wide: 0.98, faceX: 6, gazeX: 5, faceY: -5 }, shapes: { brows: 'sad', mouth: 'open' } },
    { at: 21, pose: { tall: 0.98 }, shapes: { brows: 'sad' } },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    if (index < 2 || index > 18) return [];
    const crown = crownOf(pose, art), shakes = index > 9 && index < 16 ? (index % 2 ? 3 : -3) : 0;
    const flies = index < 6 ? [[62, 96, 'large'], [212, 90, 'large'], [48, 130, 'small'], [228, 124, 'small']] : [];
    return [centred(art, art.bang, crown.x + shakes + 2, Math.max(32, crown.y - 36)), ...flies.map(([x, y, size]) => centred(art, art.tear[size], x, y - index * 4))];
  }],
};

const ALARMED = { ...RUNS_HARD, slide: 0, lean: 4 };
const SIREN_RUN = {
  id: 'siren-run',
  label: 'Siren run',
  context: 'On the screen, over other apps: the processor has been full for minutes. Moru runs up and down with a siren on its head; poses 4 to 15 loop.',
  frames: 24,
  airborne: true,
  durationsMs: paced({ 3: 70, 4: 70, 5: 70, 6: 70, 7: 70, 8: 70, 9: 70, 10: 70, 11: 70, 12: 70, 13: 70, 14: 70, 17: 420 }),
  keys: [
    { at: 1, pose: { ...CROUCH, tail: -4 }, shapes: { brows: 'sad', mouth: 'open' }, ease: 'out' },
    ...[2, 6, 10].flatMap(at => [
      { at, pose: { ...ALARMED, lift: 10, tall: 1.02, leftX: 14, leftY: 2, rightX: 10, rightY: -14, tail: 12 }, shapes: { brows: 'sad', mouth: 'open', left: 'raised', right: 'raised' } },
      { at: at + 1, pose: { ...ALARMED, lift: 0, tall: 0.96, leftX: 4, rightX: 2, tail: -2 }, shapes: { brows: 'sad', mouth: 'open', left: 'raised', right: 'raised' } },
      { at: at + 2, pose: { ...ALARMED, lift: 10, tall: 1.02, lean: -2, leftX: -8, leftY: -14, rightX: -12, rightY: 2, tail: 12 }, shapes: { brows: 'sad', mouth: 'open', left: 'raised', right: 'raised' } },
      { at: at + 3, pose: { ...ALARMED, lift: 0, tall: 0.96, lean: -2, leftX: 2, rightX: 0, tail: -2 }, shapes: { brows: 'sad', mouth: 'open', left: 'raised', right: 'raised' } },
    ]),
    { at: 15, pose: { tall: 0.93, wide: 1.04, faceY: 3, tail: -6 }, shapes: { ...EFFORT, brows: 'sad' } },
    { at: 17, pose: { tall: 0.97, wide: 1.02, faceY: 0, tail: 2 }, shapes: { brows: 'sad', mouth: 'open' } },
    { at: 19, pose: { tall: 0.95, wide: 1.03, faceY: 2 }, shapes: { ...BLINK, brows: 'sad' } },
    { at: 21, pose: { tall: 0.98 }, shapes: { brows: 'sad' } },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    if (index < 1 || index > 21) return [];
    const crown = crownOf(pose, art), side = index % 4 < 2 ? 'left' : 'right', sign = side === 'left' ? -1 : 1;
    const top = crown.y + 7 - art.siren.left.h;
    const drops = index > 2 && index < 16 ? [placed(art, art.tear.large, 60 - (index % 3) * 8, 104 - (index % 3) * 6), placed(art, art.tear.small, 222 + (index % 3) * 6, 108 - (index % 3) * 6)] : [];
    return [placed(art, art.siren[side], crown.x - art.siren.left.w / 2, top), centred(art, art.beam[side], crown.x + sign * 46, top + 16), ...drops];
  }],
};

const FAN_HOT = { tall: 0.94, wide: 1.03, bulge: 0.04, faceX: -14, faceY: 3, slide: -18 };
const FAN_HELD = { ...HOT, right: 'raised', flank: 'round' };
const HAND_FAN_CLIP = {
  id: 'hand-fan',
  label: 'Hand fan',
  context: 'On the screen, over other apps: the fans of the Mac turn near their top speed. Moru sweats, steams at the top of its head and fans itself; poses 5 to 16 loop.',
  frames: 24,
  airborne: true,
  durationsMs: paced({ 5: 90, 6: 90, 7: 90, 9: 90, 10: 90, 11: 90, 13: 90, 14: 90, 15: 90, 17: 420 }),
  keys: [
    { at: 1, pose: { tall: 0.98, faceY: 1, slide: -6 }, shapes: { eyes: 'half' }, ease: 'out' },
    { at: 3, pose: { ...FAN_HOT, rightX: 6, rightY: -26 }, shapes: { right: 'raised', flank: 'round', brows: 'sad' } },
    ...[4, 8, 12].flatMap((at, i) => [
      { at, pose: { ...FAN_HOT, rightX: 6, rightY: -30, tail: 2 }, shapes: { ...FAN_HELD, ...(i === 1 ? { eyes: 'squint' } : {}) } },
      { at: at + 1, pose: { ...FAN_HOT, rightX: -2, rightY: -30, tail: 5 }, shapes: { ...FAN_HELD, ...(i === 1 ? { eyes: 'squint' } : {}) } },
      { at: at + 2, pose: { ...FAN_HOT, rightX: 6, rightY: -30, tail: 2, tall: 0.95 }, shapes: FAN_HELD },
      { at: at + 3, pose: { ...FAN_HOT, rightX: -2, rightY: -30, tail: -1, tall: 0.95 }, shapes: FAN_HELD },
    ]),
    { at: 16, pose: { ...FAN_HOT, rightX: 6, rightY: -30 }, shapes: FAN_HELD },
    { at: 18, pose: { ...FAN_HOT, rightX: 6, rightY: -28, tall: 0.96 }, shapes: FAN_HELD },
    { at: 21, pose: { tall: 0.99, slide: -6 }, shapes: { eyes: 'half' } },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    if (index < 3 || index > 19) return [];
    const crown = crownOf(pose, art), age = index % 4, isOver = pose.rightX < 2, fan = art.handFan[isOver ? 'over' : 'up'];
    const holds = { x: 196 + pose.slide + pose.rightX, y: 178 + pose.rightY };
    return [
      placed(art, fan, isOver ? holds.x + 10 - fan.w : holds.x - fan.w / 2 + 6, holds.y - fan.h + 6, { underPaws: true }),
      ...[-1, 0, 1].map(side => centred(art, art.steam[(age + side + 4) % 4 < 2 ? 'small' : 'large'], crown.x - 8 + side * 26 + (age % 2 ? 3 : -3), crown.y - 16 - ((age + side + 4) % 4) * 11)),
      placed(art, art.tear.large, 68 - age, 116 + age * 9), placed(art, art.tear[age % 2 ? 'small' : 'large'], 132, 112 + age * 3),
    ];
  }],
};

const IN_ICE = { tall: 0.98, wide: 0.98, faceY: -3 };
const ICE_LEFT = 52;
const iceAt = (art, top) => [placed(art, art.ice.back, ICE_LEFT + UNIT, top + UNIT, { behind: true }), placed(art, art.ice.front, ICE_LEFT, top)];
const ICE_CUBE = {
  id: 'ice-cube',
  label: 'Ice cube',
  context: 'On the screen, over other apps: macOS slows the Mac because of the heat. A block of ice comes down over Moru, who cools off in it with its tail outside; pose 18 is held. The ice does not say that the Mac is cool.',
  frames: 24,
  airborne: true,
  durationsMs: paced({ 2: 80, 3: 70, 4: 150, 7: 80, 8: 80, 9: 80, 10: 80, 14: 160, 15: 160, 17: 420 }),
  keys: [
    { at: 1, pose: { tall: 0.94, wide: 1.03, faceY: -4 }, shapes: { eyes: 'half' }, ease: 'out' },
    { at: 3, pose: { tall: 0.94, wide: 1.03, faceY: -6 }, shapes: { mouth: 'open' } },
    { at: 4, pose: { tall: 0.93, wide: 1, faceY: 1, tail: 20 }, shapes: { ...BLINK, mouth: 'open' } },
    { at: 6, pose: { ...IN_ICE, faceY: -4, tail: 14 }, shapes: { mouth: 'open' } },
    ...[7, 9].flatMap(at => [{ at, pose: { ...IN_ICE, slide: -2, tail: 16 }, shapes: { ...BLINK, brows: 'sad' } }, { at: at + 1, pose: { ...IN_ICE, slide: 2, tail: 10 }, shapes: { ...BLINK, brows: 'sad' } }]),
    { at: 12, pose: { ...IN_ICE, tail: 0 }, shapes: { eyes: 'half' } },
    { at: 14, pose: { ...IN_ICE, bend: -4, tail: 12 }, shapes: HAHA },
    { at: 16, pose: { ...IN_ICE, bend: 4, tail: 0 }, shapes: HAHA },
    { at: 17, pose: { ...IN_ICE, tail: 8 }, shapes: GLAD },
    { at: 19, pose: { ...IN_ICE, tail: 4 }, shapes: GLAD },
    { at: 20, pose: { tall: 1.03, wide: 0.99, lift: 6, faceY: -5, tail: 14 }, shapes: HAHA },
    { at: 22, pose: {} },
  ],
  props: [(pose, shapes, index, art) => {
    if (index < 2 || index > 21) return [];
    const top = art.rig.ground - art.ice.front.h + 4, crown = crownOf(pose, art);
    if (index > 19) return [[70, 100], [230, 96], [90, 160], [216, 156], [150, 66]].map(([x, y], i) => centred(art, art.snow[(index + i) % 2 ? 'small' : 'large'], x + (x > 146 ? 1 : -1) * (index - 20) * 5, y));
    if (index < 4) return [...iceAt(art, index === 2 ? 10 : 36), centred(art, art.steam.small, crown.x, crown.y - 8)];
    const drifts = [[84, 60, 0], [150, 48, 2], [214, 60, 1]].map(([x, y, late]) => centred(art, art.snow[(index + late) % 4 < 2 ? 'small' : 'large'], x, y - ((index + late) % 4) * 5));
    return [...iceAt(art, top), ...(index > 5 ? drifts : [])];
  }],
};

export const WORK_CLIPS = { art, clips: [MONITOR_READ, DESK_TYPE, NOD_OFF, HEADS_UP, SIGH, CRATE_SEND, LEVER_PULL, MERGE_CHEER, GALUMPH, SETTLE_IN, GALUMPH_LEFT, NOTEPAD_JOT, TWO_SHEETS, PIN_NOTE, BOARD_POINT, GLIDE, PICKED_UP, CUT_OFF, CALL_OUT, PLEAD, SULK, TEARFUL, PROUD, LOOK_AT_ME, THANKS, HOP_OUT, KNOCK, ANGRY, GIGGLE, TWIRL, BALL_BOUNCE, SERENADE, FISH_MAGIC, BIG_SNEEZE, HIDE_PEEK, WEIGHED_DOWN, OVERHEATED, BOXED_IN, RACING, CLASH, MAP_INSPECT, LETTER, LOW_BATTERY, RECHARGED, SWEEP, GEAR_STUCK, PUZZLED, ASK_LEAVE, PARCEL, STARTLED, SIREN_RUN, HAND_FAN_CLIP, ICE_CUBE] };
