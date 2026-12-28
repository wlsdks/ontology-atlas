/**
 * Moru facing the viewer, as data: his body, eyes, mouths, flippers and what a feeling puts beside him,
 * typed as pixel maps, and the clips in which he comes out on the screen. Left and right are the viewer's.
 */

const flipped = rows => { const width = Math.max(...rows.map(row => row.length)); return rows.map(row => [...row.padEnd(width)].reverse().join('')); };

/** One half of the body from its middle outward, one drawn pixel per character: the cap over the eyes, the mask and the belly. */
const HALF_BODY = [
  'sss',
  'sssss',
  'sssssss',
  'ssssssss',
  'sssssssss',
  'sssssssss',
  'ssssssssss',
  'ssssssssss',
  'ssssssssss',
  'svvvvssssss',
  'vvvvvvvvsss',
  'vvvvvvvvvss',
  'vvvvvvvvvvs',
  'vvvvvvvvvvs',
  'vvvvvvvvvvs',
  'vvvvvvvvvvvs',
  'vvvvvvvvvvvs',
  'vvvvvvvvvvvs',
  'vvvvvvvvvvvs',
  'vvvvvvvvvvvs',
  'vvvvvvvvvvv',
];
const BODY = HALF_BODY.map(half => [...half.padEnd(12)].reverse().join('') + half.padEnd(12));

const FOOT = ['  iiii ', ' iiiiii', 'iiiiiii', 'mmmiiii'];
const UP = [' iii   ', 'iiiii  ', 'iiiiii ', 'miiiiii', ' mmiiii', '  mmiii'];
const OUT = ['   iiii', ' iiiiii', 'iiiiiii', 'mmmmii '];
const DOWN = ['   iii', '  iiii', ' iiiii', 'iiiiii', 'mmiii ', ' mmi  '];
const IN = [' iiii ', 'iiiiii', 'miiiii', ' mmmm '];
/** One of two flippers laid together before the chest, their tips up in the middle. */
const CLASP = ['    ii', '   iii', '  iiii', ' iiiii', 'iiiiim', 'mmiim '];

/** An oval of ink with lights in it, each `[left, top, width, height]`. */
const oval = (w, h, lights = []) => Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => {
  if (((x + 0.5 - w / 2) / (w / 2)) ** 2 + ((y + 0.5 - h / 2) / (h / 2)) ** 2 > 1) return ' ';
  return lights.some(([left, top, lw, lh]) => x >= left && x < left + lw && y >= top && y < top + lh) ? '.' : '#';
}).join(''));
/** A brow over an eye: `slant` rows from its outer end to its inner one, up for a plea and down for a sulk. */
const browed = (eye, slant, gap = 3) => {
  const w = 16, rows = Array.from({ length: Math.abs(slant) + 5 + gap }, () => Array(w).fill(' '));
  for (let x = 0; x < w; x++) for (let t = 0; t < 5; t++) rows[Math.round((slant > 0 ? 1 - x / (w - 1) : x / (w - 1)) * Math.abs(slant)) + t][x] = '#';
  const pad = Math.floor((w - eye[0].length) / 2);
  return [...rows.map(row => row.join('')), ...eye.map(row => ' '.repeat(pad) + row + ' '.repeat(w - pad - row.length))];
};
const EYE = oval(9, 17);
/** For the viewer's left eye; the other is its mirror. `drop` is how far below the open eye's middle it sits. */
export const FRONT_EYES = {
  open: { rows: EYE, drop: 0 },
  wide: { rows: oval(17, 19, [[4, 3, 5, 5]]), drop: -1 },
  plea: { rows: browed(oval(17, 19, [[4, 3, 6, 6], [10, 12, 3, 3]]).map(row => row.slice(0, 16)), 5, 2), drop: -6 },
  sad: { rows: browed(EYE, 6), drop: -6 },
  sulk: { rows: browed(oval(11, 11), -6, 0), drop: -1 },
  aside: { rows: oval(17, 17, [[2, 4, 9, 9]]), drop: 0 },
};
export const FRONT_MOUTHS = {
  smile: ['###     ###     ###', ' ###   #####   ### ', '  #####   #####  ', '   ###     ###   '],
  grin: ['###################', ' ################# ', ' ################# ', '  ###############  ', '   #############   ', '     #########     '],
  o: oval(9, 10),
  frown: ['    #########    ', '  #############  ', ' ####       #### ', '###           ###', '##             ##'],
  wobble: ['  ###      ###   ', ' #####   ######  ', '### #######  ### ', '##   #####    ###'],
  puff: ['   #######   ', '  #########  ', ' ###     ### '],
};
export const FRONT_MARKS = {
  heart: { unit: 4, rows: [' ## ## ', '#######', '#######', ' ##### ', '  ###  ', '   #   '] },
  heartSmall: { unit: 4, rows: ['# #', '###', ' # '] },
  tear: { unit: 4, light: true, rows: [' # ', '###', '###'] },
  call: { unit: 4, rows: ['##', '##', '##', '##', '  ', '##'] },
  shine: { unit: 4, rows: ['  #  ', '  #  ', '#####', '  #  ', '  #  '] },
  shineSmall: { unit: 4, rows: [' # ', '###', ' # '] },
  steam: { unit: 4, rows: [' ## ', '####', ' ###'] },
  note: { unit: 4, rows: [' ####', ' #  #', ' #  #', '##  #', '## ##', '   ##'] },
  /** The hind flippers, which show below the belly once the front ones leave the floor. */
  hind: { unit: 5, ring: 5, rows: ['iiii    iiii'] },
};
export const FRONT_ARMS = {
  'up-left': UP, 'up-right': flipped(UP), 'out-left': OUT, 'out-right': flipped(OUT),
  'down-left': DOWN, 'down-right': flipped(DOWN), 'in-left': IN, 'in-right': flipped(IN), 'clasp-left': CLASP, 'clasp-right': flipped(CLASP),
};
export const FRONT_BODY = { rows: BODY, foot: { left: FOOT, right: flipped(FOOT) }, floor: 195, centre: 128, eyesApart: 23, eyesY: 129, noseY: 143, whiskersApart: 42, whiskersY: [148, 157], feetApart: 29 };

/** Where each arm hangs, as moves of its foot. */
const ARMS = {
  up: { leftX: -30, leftY: -52, rightX: 30, rightY: -52 },
  out: { leftX: -36, leftY: -24, rightX: 36, rightY: -24 },
  hips: { leftX: -26, leftY: -18, rightX: 26, rightY: -18 },
  chest: { leftX: 14, leftY: -8, rightX: -14, rightY: -8 },
};
const UP_BOTH = { left: 'up-left', right: 'up-right' };
const OUT_BOTH = { left: 'out-left', right: 'out-right' };
const DOWN_BOTH = { left: 'down-left', right: 'down-right' };
const CLASPED = { left: 'clasp-left', right: 'clasp-right' };
const face = (eyes, mouth, more = {}) => ({ facing: true, eyes, mouth, ...more });
const GLAD = face('happy', 'grin'), CALM = face('open', 'smile'), SHUT = face('squint', 'smile');
/** Half turned, between his side and his front. */
const TURN = { tall: 1.02, wide: 0.84, slide: -13, faceX: -10, tail: 6 };
const SQUASH = { tall: 0.86, wide: 1.08, bulge: 0.08, faceY: 4 };
const crown = pose => ({ x: 128 + pose.lean + pose.bend, y: 195 - 105 * pose.tall - pose.lift });
const mark = (art, name, x, y) => { const sprite = art.marks[name]; return { draw: (canvas, size) => art.stamp(canvas, size, sprite, art.snap(x - sprite.w / 2), art.snap(y - sprite.h / 2)) }; };
/** `marks(age, crown, pose)` for the poses `from` to `to`, each `[name, x, y]`. */
const beside = (from, to, marks) => (pose, shapes, index, art) => index < from || index > to ? [] : marks(index - from, crown(pose), pose).map(one => mark(art, ...one));
const stands = (pose, shapes, index, art) => {
  if (!shapes.facing || !shapes.left && !shapes.right) return [];
  const sprite = art.marks.hind;
  return [{ underPaws: true, draw: (canvas, size) => art.stamp(canvas, size, sprite, art.snap(128 - sprite.w / 2), art.snap(200 - sprite.h - pose.lift)) }];
};
const clip = (id, label, context, durationsMs, keys, props = []) => ({ id, label, context, frames: durationsMs.length, airborne: true, travel: true, durationsMs, keys, props: [stands, ...props] });

const swing = (at, side) => {
  const arm = side > 0 ? { leftX: -30, leftY: -52 } : { rightX: 30, rightY: -52 }, shapes = { ...GLAD, ...(side > 0 ? { left: 'up-left' } : { right: 'up-right' }) };
  return [
    { at, pose: { tall: 1.06, lift: 8, bend: 5 * side, cant: 2 * side, faceY: -3, ...arm }, shapes },
    { at: at + 1, pose: { tall: 0.95, wide: 1.04, bend: 15 * side, cant: 6 * side, ...arm }, shapes },
    { at: at + 2, pose: { tall: 1.01, bend: 11 * side, cant: 4 * side, ...arm, ...(side > 0 ? { leftY: -46 } : { rightY: -46 }) }, shapes },
  ];
};
const leap = (at, shapes) => [[5, 1.08], [17, 1.1], [25, 1.06], [22, 1.05], [9, 1.08]].map(([lift, tall], i) => ({ at: at + i, pose: { lift, tall, wide: 0.95, faceY: -4, ...ARMS.up, leftY: -52 - i % 2 * 8, rightY: -52 - i % 2 * 8 }, shapes }));

export const FRONT_CLIPS = [
  clip('drop-in', 'Drop in', 'Out on the screen: Moru falls out of the menu bar and lands. Poses 3 to 6 are the fall and loop on their own; the window moves the cell.',
    [60, 50, 50, 70, 70, 70, 70, 40, 70, 90, 70, 70, 60, 60, 70, 80, 120, 240, 120, 240, 120, 90, 90, 200],
    [
      { at: 1, pose: { tall: 0.98 }, shapes: face('wide', 'o') },
      { at: 2, pose: { tall: 1.08, wide: 0.93, lift: 8, ...ARMS.up }, shapes: face('wide', 'o', UP_BOTH) },
      { at: 3, pose: { tall: 1.12, wide: 0.9, lift: 8, faceY: -3, ...ARMS.up }, shapes: face('wide', 'o', UP_BOTH) },
      { at: 4, pose: { tall: 1.12, wide: 0.9, lift: 8, faceY: -3, bend: 4, cant: 3, ...ARMS.up, leftY: -44, rightY: -60 }, shapes: face('wide', 'o', UP_BOTH) },
      { at: 5, pose: { tall: 1.12, wide: 0.9, lift: 8, faceY: -3, ...ARMS.up }, shapes: face('wide', 'o', UP_BOTH) },
      { at: 6, pose: { tall: 1.12, wide: 0.9, lift: 8, faceY: -3, bend: -4, cant: -3, ...ARMS.up, leftY: -60, rightY: -44 }, shapes: face('wide', 'o', UP_BOTH) },
      { at: 7, pose: { tall: 1.04, ...ARMS.out }, shapes: face('squint', 'o', OUT_BOTH) },
      { at: 8, pose: { tall: 0.62, wide: 1.26, bulge: 0.12, faceY: 8, leftX: -12, rightX: 12 }, shapes: face('squint', 'wobble') },
      { at: 9, pose: { tall: 0.68, wide: 1.2, bulge: 0.12, faceY: 7, leftX: -10, rightX: 10 }, shapes: face('squint', 'wobble') },
      { at: 11, pose: { tall: 1.12, wide: 0.92, lift: 12, faceY: -3, ...ARMS.out }, shapes: face('open', 'smile', OUT_BOTH), ease: 'out' },
      { at: 13, pose: { tall: 1.03 }, shapes: CALM, ease: 'in' },
      { at: 14, pose: SQUASH, shapes: SHUT },
      { at: 15, pose: { tall: 1.03 }, shapes: CALM },
      { at: 17, pose: { faceX: -9, gazeX: -4, tall: 1.02 }, shapes: CALM },
      { at: 19, pose: { faceX: 9, gazeX: 4, tall: 1.02 }, shapes: CALM },
      { at: 21, pose: TURN },
      { at: 22, pose: { tall: 0.99, tail: 2 } },
    ],
    [beside(8, 10, (age, top) => [['shineSmall', 52 - age * 8, 168 - age * 6], ['shineSmall', 204 + age * 8, 168 - age * 6]])]),

  clip('call-out', 'Call out', 'Out on the screen: somebody waits for the person. Moru starts, waves both flippers over his head and calls.',
    [120, 80, 70, 90, 90, 70, 70, 80, 70, 70, 80, 70, 70, 80, 70, 70, 90, 90, 80, 90, 120, 90, 90, 160],
    [
      { at: 1, pose: TURN },
      { at: 2, pose: SQUASH, shapes: face('squint', 'puff') },
      { at: 3, pose: { tall: 1.14, wide: 0.92, lift: 10, faceY: -5, ...ARMS.out }, shapes: face('wide', 'o', OUT_BOTH), ease: 'out' },
      { at: 4, pose: { tall: 1.06, faceY: -3, ...ARMS.up }, shapes: face('wide', 'o', UP_BOTH) },
      ...[5, 7, 9, 11, 13, 15].map((at, i) => ({ at, pose: { tall: i % 2 ? 1.07 : 1.02, bend: i % 2 ? 7 : -7, cant: i % 2 ? 3 : -3, faceY: -3, leftX: i % 2 ? -22 : -36, leftY: i % 2 ? -58 : -46, rightX: i % 2 ? 36 : 22, rightY: i % 2 ? -46 : -58 }, shapes: face('open', i % 3 === 2 ? 'o' : 'grin', UP_BOTH) })),
      { at: 17, pose: { tall: 0.94, wide: 1.04, faceY: 2 }, shapes: face('squint', 'smile') },
      { at: 19, pose: { tall: 1.04, faceY: -2 }, shapes: CALM },
      { at: 21, pose: TURN },
      { at: 22, pose: { tall: 0.99, tail: 2 } },
    ],
    [beside(3, 6, (age, top) => [['call', top.x, top.y - 22]])]),

  clip('call-dance', 'Call dance', 'Out on the screen while somebody waits for the person: he swings from side to side with a flipper up, and leaps with both. Poses 3 to 20 loop on their own.',
    [120, 80, 70, 90, 130, 90, 90, 130, 90, 90, 130, 90, 90, 130, 90, 90, 60, 80, 100, 80, 60, 90, 90, 120],
    [
      { at: 1, pose: TURN },
      { at: 2, pose: { tall: 0.96 }, shapes: SHUT },
      ...swing(3, 1), ...swing(6, -1), ...swing(9, 1), ...swing(12, -1),
      { at: 15, pose: { tall: 0.86, wide: 1.08, bulge: 0.08, faceY: 4 }, shapes: SHUT },
      ...leap(16, { ...GLAD, ...UP_BOTH }),
      { at: 21, pose: TURN },
      { at: 22, pose: { tall: 0.99, tail: 2 } },
    ],
    [beside(4, 13, (age, top) => [['note', age < 5 ? 214 + age * 2 : 42 - (age - 5) * 2, 92 - age % 5 * 8]]), beside(17, 19, (age) => [['shine', 40 - age * 4, 70 - age * 4], ['shine', 216 + age * 4, 70 - age * 4]])]),

  clip('plead', 'Plead', 'Out on the screen while somebody waits for the person: he looks up at them, flippers together. Poses 6 to 17 loop on their own.',
    [160, 80, 90, 110, 140, 700, 90, 500, 200, 300, 200, 300, 200, 90, 600, 120, 120, 300, 90, 90, 90, 90, 90, 160],
    [
      { at: 1, pose: TURN },
      { at: 2, pose: { tall: 0.97 }, shapes: SHUT },
      { at: 4, pose: { tall: 0.98, faceY: -4, ...ARMS.chest }, shapes: face('plea', 'wobble', CLASPED) },
      { at: 5, pose: { tall: 1.03, faceY: -5, ...ARMS.chest }, shapes: face('plea', 'smile', CLASPED) },
      { at: 6, pose: { tall: 1.03, faceY: -5, ...ARMS.chest }, shapes: face('squint', 'smile', CLASPED) },
      { at: 7, pose: { tall: 1.03, faceY: -5, ...ARMS.chest }, shapes: face('plea', 'smile', CLASPED) },
      { at: 9, pose: { tall: 1.02, faceY: -5, bend: 9, cant: 6, ...ARMS.chest }, shapes: face('plea', 'smile', CLASPED) },
      { at: 11, pose: { tall: 1.02, faceY: -5, bend: -9, cant: -6, ...ARMS.chest }, shapes: face('plea', 'smile', CLASPED) },
      { at: 13, pose: { tall: 1.03, faceY: -5, ...ARMS.chest }, shapes: face('squint', 'smile', CLASPED) },
      { at: 14, pose: { tall: 1.03, faceY: -5, ...ARMS.chest }, shapes: face('plea', 'wobble', CLASPED) },
      { at: 16, pose: { tall: 0.98, faceY: -3, ...ARMS.chest }, shapes: face('plea', 'smile', CLASPED) },
      { at: 18, pose: { tall: 1.02 }, shapes: CALM },
      { at: 21, pose: TURN },
      { at: 22, pose: { tall: 0.99, tail: 2 } },
    ]),

  clip('sulk', 'Sulk', 'Out on the screen: the wait has become long. He puffs up, stamps, and looks away and back.',
    [160, 80, 90, 160, 80, 90, 80, 90, 80, 90, 140, 160, 500, 160, 90, 400, 90, 300, 120, 90, 90, 90, 90, 160],
    [
      { at: 1, pose: TURN },
      { at: 2, pose: { tall: 0.95 }, shapes: face('sulk', 'puff') },
      { at: 3, pose: { tall: 0.98, wide: 1.06, bulge: 0.05, ...ARMS.hips }, shapes: face('sulk', 'puff', DOWN_BOTH) },
      ...[4, 6, 8].flatMap((at, i) => [
        { at, pose: { tall: 1.05, wide: 1.02, bend: i % 2 ? 6 : -6, cant: i % 2 ? 3 : -3, lift: 6, ...ARMS.hips }, shapes: face('sulk', 'frown', DOWN_BOTH) },
        { at: at + 1, pose: { tall: 0.92, wide: 1.1, bulge: 0.08, faceY: 2, ...ARMS.hips }, shapes: face('sulk', 'puff', DOWN_BOTH) },
      ]),
      { at: 11, pose: { tall: 1, wide: 1.06, bulge: 0.05, faceX: 14, gazeX: 4, faceY: -4, ...ARMS.hips }, shapes: face('asleep', 'puff', DOWN_BOTH) },
      { at: 13, pose: { tall: 1, wide: 1.06, bulge: 0.05, faceX: 14, gazeX: 4, faceY: -4, ...ARMS.hips }, shapes: face('asleep', 'puff', DOWN_BOTH) },
      { at: 14, pose: { tall: 1, wide: 1.06, bulge: 0.05, faceX: 12, faceY: -3, ...ARMS.hips }, shapes: face('sulk', 'puff', DOWN_BOTH) },
      { at: 15, pose: { tall: 1, wide: 1.05, bulge: 0.05, ...ARMS.hips }, shapes: face('sulk', 'puff', DOWN_BOTH) },
      { at: 18, pose: { tall: 1 }, shapes: face('sulk', 'puff') },
      { at: 21, pose: TURN },
      { at: 22, pose: { tall: 0.99, tail: 2 } },
    ],
    [beside(3, 10, (age, top) => [['steam', 40 - age % 4 * 6, 110 - age % 4 * 8], ['steam', 216 + age % 4 * 6, 110 - age % 4 * 8]])]),

  clip('tearful', 'Tearful', 'Out on the screen: something the person asked for failed. He holds back tears. It says nothing of why.',
    [160, 90, 110, 160, 130, 130, 130, 130, 130, 130, 130, 130, 130, 130, 200, 90, 300, 120, 120, 120, 90, 90, 90, 160],
    [
      { at: 1, pose: TURN },
      { at: 2, pose: { tall: 0.97 }, shapes: face('sad', 'frown') },
      { at: 4, pose: { tall: 0.92, wide: 1.04, bulge: 0.05, faceY: 3 }, shapes: face('sad', 'wobble') },
      ...[5, 6, 7, 8, 9, 10, 11, 12, 13].map((at, i) => ({ at, pose: { tall: i % 2 ? 0.93 : 0.91, wide: 1.04, bulge: 0.05, faceY: 3, bend: i % 2 ? 1.5 : -1.5 }, shapes: face('plea', i % 2 ? 'frown' : 'wobble') })),
      { at: 14, pose: { tall: 0.92, wide: 1.04, faceY: 3, rightX: -6, rightY: -40 }, shapes: face('asleep', 'wobble', { right: 'in-right' }) },
      { at: 16, pose: { tall: 0.95, wide: 1.02, faceY: 1 }, shapes: face('sad', 'frown') },
      { at: 19, pose: { tall: 0.99 }, shapes: face('sad', 'smile') },
      { at: 21, pose: TURN },
      { at: 22, pose: { tall: 0.99, tail: 2 } },
    ],
    [beside(5, 13, age => [['tear', 98 - age % 4, 150 + age % 4 * 7], ['tear', 158 + (age + 2) % 4, 150 + (age + 2) % 4 * 7]])]),

  clip('proud', 'Proud', 'Out on the screen: long work ended well. He draws himself up, flippers on his hips, and shines.',
    [160, 80, 80, 110, 160, 90, 90, 90, 90, 90, 90, 260, 90, 90, 300, 90, 200, 120, 100, 90, 90, 90, 90, 160],
    [
      { at: 1, pose: TURN },
      { at: 2, pose: SQUASH, shapes: SHUT },
      { at: 4, pose: { tall: 1.12, wide: 0.98, bulge: -0.05, faceY: -6, ...ARMS.hips }, shapes: face('happy', 'smile', DOWN_BOTH), ease: 'out' },
      { at: 7, pose: { tall: 1.1, wide: 1, bend: 5, cant: 3, faceY: -6, ...ARMS.hips }, shapes: face('happy', 'grin', DOWN_BOTH) },
      { at: 10, pose: { tall: 1.1, wide: 1, bend: -5, cant: -3, faceY: -6, ...ARMS.hips }, shapes: face('happy', 'grin', DOWN_BOTH) },
      { at: 13, pose: { tall: 1.12, wide: 0.98, faceY: -7, ...ARMS.hips }, shapes: face('happy', 'grin', DOWN_BOTH) },
      { at: 17, pose: { tall: 1.08, faceY: -4, ...ARMS.hips }, shapes: face('open', 'smile', DOWN_BOTH) },
      { at: 19, pose: { tall: 1.02 }, shapes: CALM },
      { at: 21, pose: TURN },
      { at: 22, pose: { tall: 0.99, tail: 2 } },
    ],
    [beside(4, 15, (age) => [[age % 4 < 2 ? 'shineSmall' : 'shine', 38, 96], [age % 4 < 2 ? 'shine' : 'shineSmall', 218, 74], ...(age % 4 === 3 ? [] : [['shineSmall', 210, 128]])])]),

  clip('thanks', 'Thanks', 'Out on the screen: the person answered. A heart, a bow, and he is ready to go.',
    [120, 80, 80, 90, 90, 90, 110, 110, 110, 110, 110, 90, 100, 260, 100, 90, 90, 90, 90, 90, 90, 90, 90, 160],
    [
      { at: 1, pose: TURN },
      { at: 2, pose: SQUASH, shapes: SHUT },
      { at: 3, pose: { tall: 1.1, wide: 0.95, lift: 12, faceY: -4, ...ARMS.up }, shapes: { ...GLAD, ...UP_BOTH } },
      { at: 5, pose: { tall: 0.96, ...ARMS.chest }, shapes: face('happy', 'smile', CLASPED) },
      { at: 7, pose: { tall: 1.02, bend: 5, cant: 3, ...ARMS.chest }, shapes: face('happy', 'smile', CLASPED) },
      { at: 9, pose: { tall: 1.02, bend: -5, cant: -3, ...ARMS.chest }, shapes: face('happy', 'smile', CLASPED) },
      { at: 11, pose: { tall: 1.02, ...ARMS.chest }, shapes: face('happy', 'smile', CLASPED) },
      { at: 13, pose: { tall: 0.78, wide: 1.08, bulge: 0.04, faceY: 14 }, shapes: SHUT },
      { at: 14, pose: { tall: 0.8, wide: 1.07, bulge: 0.04, faceY: 13 }, shapes: SHUT },
      { at: 16, pose: { tall: 1.05, faceY: -2 }, shapes: GLAD },
      { at: 18, pose: { tall: 1.02, rightX: 30, rightY: -52 }, shapes: face('open', 'smile', { right: 'up-right' }) },
      { at: 19, pose: { tall: 1.02, rightX: 38, rightY: -44 }, shapes: face('open', 'smile', { right: 'up-right' }) },
      { at: 20, pose: { tall: 1.02, rightX: 30, rightY: -52 }, shapes: face('open', 'smile', { right: 'up-right' }) },
      { at: 21, pose: TURN },
      { at: 22, pose: { tall: 0.99, tail: 2 } },
    ],
    [beside(4, 11, (age, top) => [[age < 1 || age > 6 ? 'heartSmall' : 'heart', 200 + Math.sin(age * 1.3) * 5, 98 - age * 8], ...(age > 2 ? [['heartSmall', 54 - Math.sin(age) * 4, 116 - age * 7]] : [])])]),

  clip('hop-out', 'Hop out', 'Out on the screen: he crouches and jumps back up to where he came from. Poses 5 to 8 are the rise and loop on their own; the window moves the cell.',
    [80, 70, 90, 130, 60, 60, 60, 60, 60, 60, 60, 60],
    [
      { at: 1, pose: TURN },
      { at: 2, pose: { tall: 0.9, wide: 1.05, faceY: -4, gazeY: -4 }, shapes: CALM },
      { at: 3, pose: { tall: 0.68, wide: 1.18, bulge: 0.12, faceY: 4, leftX: -10, rightX: 10 }, shapes: SHUT },
      { at: 4, pose: { tall: 1.22, wide: 0.84, lift: 10, faceY: -6, ...ARMS.up, leftY: -62, rightY: -62 }, shapes: { ...GLAD, ...UP_BOTH } },
      { at: 5, pose: { tall: 1.18, wide: 0.86, lift: 10, faceY: -6, ...ARMS.up, leftY: -66, rightY: -58 }, shapes: { ...GLAD, ...UP_BOTH } },
      { at: 7, pose: { tall: 1.18, wide: 0.86, lift: 10, faceY: -6, ...ARMS.up, leftY: -58, rightY: -66 }, shapes: { ...GLAD, ...UP_BOTH } },
      { at: 8, pose: { tall: 1.1, wide: 0.92, lift: 6, ...ARMS.out }, shapes: { ...CALM, ...OUT_BOTH } },
      { at: 9, pose: SQUASH, shapes: SHUT },
      { at: 10, pose: TURN },
    ]),
];
