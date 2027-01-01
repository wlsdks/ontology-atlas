/** Author the ways Moru comes out on the screen: his own catalogue cells, cut and moved by whole pixels, with typed props round them. */
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';

const require = createRequire(import.meta.url);
const sharp = require('sharp');

const ROOT = 'assets/brand/moru';
/** A cell, and where his own 128px cell lies in it. */
const WIDE = 224, HIGH = 176, AT = 48, SOURCE = 128;
/** The row under his feet. */
const FLOOR = 148;
/** Pixels in one square of a prop, as in his clips. */
const UNIT = 2;
const COLUMNS = WIDE / UNIT;

const INK = '#17192d', MUTED = '#50569c', INDIGO = '#6d73d2', STONE = '#d6d3c9', SHADE = '#b8b4aa', IVORY = '#fff1d7';
/** Grays he has nowhere on him, from light to dark, for what stands behind him. */
const PALE = '#aaa9a5', GRAY = '#99968f', DEEP = '#777572', DARK = '#555451';
/** His clips draw their outline in two inks that look the same. */
const INKS = [INK, '#171923'];
const KEY = { k: INK, m: MUTED, i: INDIGO, s: STONE, d: SHADE, '.': IVORY, p: PALE, g: GRAY, e: DEEP, c: DARK };

const rgba = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16)).concat(255);
const empty = (w, h) => ({ w, h, data: new Uint8ClampedArray(w * h * 4) });
const sameColour = (sprite, x, y, [r, g, b]) => {
  const at = (y * sprite.w + x) * 4;
  return sprite.data[at + 3] > 0 && sprite.data[at] === r && sprite.data[at + 1] === g && sprite.data[at + 2] === b;
};

/** Lay a drawing on another by whole pixels; `shown` says which pixels of the cell may take it. */
function lay(cell, sprite, left, top, shown = () => true) {
  for (let y = 0; y < sprite.h; y++) {
    for (let x = 0; x < sprite.w; x++) {
      const from = (y * sprite.w + x) * 4, toX = x + left, toY = y + top;
      if (!sprite.data[from + 3] || toX < 0 || toY < 0 || toX >= cell.w || toY >= cell.h || !shown(toX, toY)) continue;
      cell.data.set(sprite.data.subarray(from, from + 4), (toY * cell.w + toX) * 4);
    }
  }
}

/** A prop from rows of characters, one square each, with his outline round it unless it is a mere stroke. */
function prop(rows, { ring = true } = {}) {
  const w = Math.max(...rows.map(row => row.length)) + 2, h = rows.length + 2;
  const sprite = empty(w * UNIT, h * UNIT), filled = (x, y) => (rows[y - 1]?.[x - 1] ?? ' ') !== ' ';
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const touches = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => filled(x + dx, y + dy));
      if (filled(x, y)) square(sprite, x, y, KEY[rows[y - 1][x - 1]]);
      else if (ring && touches) square(sprite, x, y, INK);
    }
  }
  return sprite;
}

function square(cell, column, row, colour) {
  const [r, g, b, a] = rgba(colour);
  for (let y = row * UNIT; y < (row + 1) * UNIT; y++) {
    for (let x = column * UNIT; x < (column + 1) * UNIT; x++) {
      if (x >= 0 && y >= 0 && x < cell.w && y < cell.h) cell.data.set([r, g, b, a], (y * cell.w + x) * 4);
    }
  }
}

const mirrored = rows => rows.map(row => [...row].reverse().join(''));
const flipped = sprite => {
  const out = empty(sprite.w, sprite.h);
  for (let y = 0; y < sprite.h; y++) for (let x = 0; x < sprite.w; x++) out.data.set(sprite.data.subarray((y * sprite.w + x) * 4, (y * sprite.w + x + 1) * 4), (y * sprite.w + sprite.w - 1 - x) * 4);
  return out;
};
/** Each row moved sideways, more the higher it is: a stiff thing that leans. */
const leaning = (rows, by) => rows.map((row, y) => {
  const shift = Math.round(by * (rows.length - 1 - y) / (rows.length - 1));
  return ' '.repeat(Math.max(0, shift) + 4).slice(Math.max(0, -shift)) + row;
});

// ---------------------------------------------------------------- his cells

const sheets = new Map();
async function load(names) {
  for (const name of names) {
    const { data, info } = await sharp(`${ROOT}/sprites/128/authored/moru-${name}.png`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    sheets.set(name, { data, w: info.width });
  }
}

function source(name, index) {
  const sheet = sheets.get(name), cell = empty(SOURCE, SOURCE);
  for (let y = 0; y < SOURCE; y++) {
    const from = (y * sheet.w + index * SOURCE) * 4;
    cell.data.set(sheet.data.subarray(from, from + SOURCE * 4), y * SOURCE * 4);
  }
  return cell;
}

/** Him alone: the strokes and drops a clip draws round him are not joined to him. */
function alone(cell) {
  const seen = new Int32Array(cell.w * cell.h), sizes = [0];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || !cell.data[start * 4 + 3]) continue;
    const mark = sizes.length, queue = [start];
    seen[start] = mark;
    for (let at = 0; at < queue.length; at++) {
      const x = queue[at] % cell.w, y = (queue[at] - x) / cell.w;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const next = (y + dy) * cell.w + x + dx;
        if (x + dx < 0 || y + dy < 0 || x + dx >= cell.w || y + dy >= cell.h || seen[next] || !cell.data[next * 4 + 3]) continue;
        seen[next] = mark;
        queue.push(next);
      }
    }
    sizes.push(queue.length);
  }
  const him = sizes.indexOf(Math.max(...sizes)), out = empty(cell.w, cell.h);
  lay(out, cell, 0, 0, (x, y) => seen[y * cell.w + x] === him);
  return out;
}

/** Cut out what `inside` holds, and say where it was. */
function cut(cell, inside) {
  const out = empty(cell.w, cell.h);
  lay(out, cell, 0, 0, inside);
  return out;
}

/** A raised flipper with its outline, without the cheek it lies on. */
function flipper(cell, [left, top, right, bottom]) {
  const indigo = rgba(INDIGO);
  return cut(cell, (x, y) => {
    if (x < left || x > right || y < top || y > bottom || [STONE, IVORY].some(colour => sameColour(cell, x, y, rgba(colour)))) return false;
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        if (Math.abs(dx) + Math.abs(dy) > 4) continue;
        const nearX = x + dx, nearY = y + dy;
        if (nearX >= left && nearX <= right && nearY >= top && nearY <= bottom && sameColour(cell, nearX, nearY, indigo)) return true;
      }
    }
    return false;
  });
}

// ---------------------------------------------------------------- the stage

const him = (cell, [name, index], { x = 0, y = 0, shown } = {}) => lay(cell, alone(source(name, index)), AT + x, AT + y, shown);

/** The bar of shade he stands on. */
function shade(cell) {
  const left = 80, top = 144, w = 64, h = 8, round = 4;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = Math.max(round - x - 0.5, x + 0.5 - (w - round), 0), dy = Math.max(round - y - 0.5, y + 0.5 - (h - round), 0);
      if (dx * dx + dy * dy <= round * round) cell.data.set([0, 0, 0, 46], ((y + top) * WIDE + x + left) * 4);
    }
  }
}

/** He meets the floor, gives and is still. What is left of the prop goes behind him meanwhile. */
const LANDS = [['picked-up', 19], ['picked-up', 20], ['picked-up', 21], ['picked-up', 22]];
const stands = (cell, pose, behind = () => {}) => {
  shade(cell);
  behind(cell);
  him(cell, pose);
};

// ---------------------------------------------------------------- tears

/** The way the crack runs, as corners of row and column: long and short runs, or it reads as lightning. */
const CRACK = [[6, 60], [11, 57], [15, 59], [24, 53], [27, 57], [38, 55], [41, 59], [52, 54], [56, 57], [64, 55], [70, 57]];
const CRACK_TOP = CRACK[0][0], CRACK_END = CRACK.at(-1)[0];
const crackAt = row => {
  const next = Math.max(1, CRACK.findIndex(([at]) => at >= row)), [fromRow, from] = CRACK[next - 1], [toRow, to] = CRACK[next];
  return from + (to - from) * (row - fromRow) / (toRow - fromRow);
};
/** The paper folded open at each side: the rows a sheet hangs on, and its torn edge as corners of reach and row. */
const FLAPS = {
  left: [
    { hangs: [10, 38], torn: [[13, 9], [10, 15], [17, 20], [12, 27], [14, 32]] },
    { hangs: [38, 65], torn: [[12, 42], [9, 48], [14, 55], [8, 59]] },
  ],
  right: [
    { hangs: [13, 33], torn: [[11, 12], [14, 19], [9, 24], [11, 29]] },
    { hangs: [33, 64], torn: [[15, 36], [12, 42], [19, 49], [11, 54], [12, 59]] },
  ],
};
/** Squares from the crack to an edge when the tear is wide open. */
const TEAR_HALF = 23;
/** Far lights in the dark behind it, so that it is a place and not a black spot. */
const LIGHTS = [[50, 20], [62, 24], [45, 34], [66, 36], [56, 15], [55, 31], [41, 43], [70, 46]];
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Whether a square lies within corners joined in turn. */
const isWithin = (corners, x, y) => corners.reduce((isIn, [x1, y1], at) => {
  const [x2, y2] = corners[(at + 1) % corners.length];
  return y1 > y !== y2 > y && x < (x2 - x1) * (y - y1) / (y2 - y1) + x1 ? !isIn : isIn;
}, false);

/** The tear: `open` of its width, its flaps folded out by `fold`, bulging by `push` squares, from one row to another. Folded paper is gray, or he would melt into it. */
function tear({ open = 0, fold = 0, push = 0, from = CRACK_TOP, to = CRACK_END }) {
  const hole = new Set(), paper = new Map(), edge = { left: [], right: [] }, key = (x, y) => y * COLUMNS + x;
  const isThin = row => edge.right[row] - edge.left[row] < 4, isLine = open === 0 && push === 0;
  for (let row = from; row <= to; row++) {
    const along = (row - from) / Math.max(1, to - from);
    const half = open * TEAR_HALF * Math.sin(Math.PI * along) ** 0.8 + push * Math.max(0, 1 - Math.abs(along - 0.5) * 3);
    edge.left[row] = Math.round(crackAt(row) - half);
    edge.right[row] = Math.round(crackAt(row) + half) + (along > 0.1 && along < 0.9 ? 1 : 0);
    for (let x = edge.left[row]; x <= edge.right[row]; x++) hole.add(key(x, row));
  }
  for (const at of hole) {
    const x = at % COLUMNS, y = (at - x) / COLUMNS;
    for (const [dx, dy] of isThin(y) ? [[1, 0]] : SIDES) if (!hole.has(key(x + dx, y + dy))) paper.set(key(x + dx, y + dy), fold > 0 ? 'p' : '.');
  }
  const sheets = fold > 0 ? Object.entries(FLAPS).flatMap(([side, list]) => list.map(({ hangs: [start, end], torn }) => {
    const way = side === 'left' ? -1 : 1, root = row => edge[side][Math.round(Math.min(end, Math.max(start, row)))], sheet = new Map();
    const corners = [[root(start), start], ...torn.map(([reach, row]) => [root(row) + way * (reach * fold + 1), row]), [root(end), end]];
    for (let row = CRACK_TOP; row <= CRACK_END; row++) {
      for (let x = 0; x < COLUMNS; x++) {
        const isBetween = row >= start && row <= end && (x - edge[side][row]) * way > 0 && (x - (corners[0][0] + (corners.at(-1)[0] - corners[0][0]) * (row - start) / (end - start))) * way <= 0;
        if (hole.has(key(x, row)) || !(isBetween || isWithin(corners, x, row))) continue;
        sheet.set(key(x, row), (x - root(row)) * way < 3 ? 'e' : 'p');
      }
    }
    return sheet;
  })) : [];
  const isHole = (x, y) => hole.has(key(Math.floor(x / UNIT), Math.floor(y / UNIT)));
  return {
    isHole,
    edge: (side, y) => edge[side][Math.floor(y / UNIT)] * UNIT,
    dark(cell) {
      for (const at of hole) square(cell, at % COLUMNS, Math.floor(at / COLUMNS), INK);
      for (const [x, y] of LIGHTS) if (SIDES.every(([dx, dy]) => hole.has(key(x + 2 * dx, y + 2 * dy)))) square(cell, x, y, MUTED);
    },
    paper(cell) {
      for (const sheet of isLine ? [paper] : [paper, ...sheets]) {
        if (!isLine) for (const at of sheet.keys()) {
          const x = at % COLUMNS, y = (at - x) / COLUMNS;
          if (sheet === paper && isThin(Math.min(CRACK_END, Math.max(CRACK_TOP, y)))) continue;
          for (const [dx, dy] of SIDES) if (!hole.has(key(x + dx, y + dy))) square(cell, x + dx, y + dy, INK);
        }
        for (const [at, colour] of sheet) square(cell, at % COLUMNS, Math.floor(at / COLUMNS), KEY[colour]);
      }
    },
  };
}

/** Bits of paper the rip throws, and the way each flies. */
const BITS = { square: ['pp', 'pp'], sliver: ['ppp'], corner: [' pp', 'ppp', 'pp '] };
const THROWN = [['square', 60, 26, -8, -5], ['sliver', 158, 24, 8, -5], ['corner', 40, 74, -9, -2], ['square', 180, 66, 8, -3], ['corner', 158, 112, 7, 1], ['sliver', 58, 118, -8, 1]];
const throws = (cell, step) => {
  for (const [bit, x, y, dx, dy] of THROWN) lay(cell, prop(BITS[bit]), x + dx * step, y + dy * step + 2 * step * step);
};
/** The row at which he takes hold of the tear, and that row in the cell his flippers come from. */
const GRIP = { row: 90, height: 64 };
/** Where the eyes of his still pose are, and where they go in the cell that shows him glad with both flippers up. */
const EYES = [{ from: [68, 60, 73, 69], smile: [57, 52, 69, 57], x: -7 }, { from: [92, 60, 97, 69], smile: [79, 52, 90, 57], x: -10 }];

/** His left flipper in the cell that shows him glad with both up. */
const GLAD_FLIPPER = [26, 53, 47, 70];
/** Him without his tail, his outline whole: the tail is still in the dark. His body begins at column `from`; a flipper over the tail, in the box `over`, stays. */
function untailed(cell, { from = 29, over = [0, 0, -1, -1] } = {}) {
  const near = (x, y, colours, by, first = from) => {
    for (let dy = -by; dy <= by; dy++) for (let dx = -by; dx <= by; dx++) {
      if (Math.abs(dx) + Math.abs(dy) <= by + 1 && x + dx >= first && x + dx < SOURCE && y + dy >= 0 && y + dy < SOURCE && colours.some(colour => sameColour(cell, x + dx, y + dy, rgba(colour)))) return true;
    }
    return false;
  };
  const [left, top, right, bottom] = over;
  return alone(cut(cell, (x, y) => {
    const isTail = sameColour(cell, x, y, rgba(MUTED));
    if (x >= left && x <= right && y >= top && y <= bottom) return !isTail || near(x, y, [INDIGO], 4, left);
    return isTail ? near(x, y, [INDIGO], 4) : near(x, y, [STONE, IVORY, INDIGO], 2);
  }));
}

/** Both flippers up, his eyes open. */
function awake() {
  const glad = untailed(alone(source('hide-peek', 14)), { over: GLAD_FLIPPER }), still = source('picked-up', 22), inBox = ([left, top, right, bottom]) => (x, y) => x >= left && x <= right && y >= top && y <= bottom;
  for (const { from, smile, x } of EYES) {
    const isSmile = inBox(smile);
    for (let at = 0; at < SOURCE * SOURCE; at++) if (isSmile(at % SOURCE, Math.floor(at / SOURCE))) glad.data.set(rgba(STONE), at * 4);
    lay(glad, cut(still, (column, row) => inBox(from)(column, row) && INKS.some(ink => sameColour(still, column, row, rgba(ink)))), x, -9);
  }
  return glad;
}

function tears() {
  const pulls = alone(source('hide-peek', 13)), grips = { left: flipper(pulls, [28, 50, 55, 78]), right: flipper(pulls, [84, 50, 110, 78]) };
  const LOOKS = awake(), PULLS = untailed(pulls, { over: [30, 54, 51, 71] }), IS_GLAD = untailed(alone(source('hide-peek', 14)), { over: GLAD_FLIPPER });
  const shows = state => cell => {
    const torn = tear(state);
    torn.dark(cell);
    torn.paper(cell);
  };
  /** Two flippers out of the dark take hold of its edges. */
  const grabs = state => cell => {
    const torn = tear(state);
    torn.dark(cell);
    torn.paper(cell);
    lay(cell, grips.left, torn.edge('left', GRIP.row) - 41, GRIP.row - GRIP.height);
    lay(cell, grips.right, torn.edge('right', GRIP.row) - 95, GRIP.row - GRIP.height);
  };
  /** He leans out of it, round and whole, and pushes its edges apart. */
  const isIn = (state, body, [x, y], step) => cell => {
    shows(state)(cell);
    lay(cell, body, AT + x, AT + y);
    if (step !== undefined) throws(cell, step);
  };
  /** Out of it; the tear ends at row `foot`, so that no tip of it hangs under him as he lands. */
  const leaps = (state, pose, { foot = FLOOR, ...at }, step) => cell => {
    const torn = empty(cell.w, cell.h);
    shows(state)(torn);
    lay(cell, torn, 0, 0, (x, y) => y < foot);
    if (step) throws(cell, step);
    him(cell, pose, at);
  };
  const crack = to => shows({ to });
  return [
    [60, crack(12)],
    [50, crack(24)],
    [60, crack(27)],
    [50, crack(41)],
    [60, crack(43)],
    [110, crack(CRACK_END)],
    [60, shows({ push: 2 })],
    [60, crack(CRACK_END)],
    [60, shows({ push: 4 })],
    [120, grabs({ open: 0.24, push: 3 })],
    [60, isIn({ open: 0.78, fold: 0.4 }, LOOKS, [-6, -24])],
    [110, isIn({ open: 0.86, fold: 0.5 }, LOOKS, [-6, -26])],
    [60, isIn({ open: 0.8, fold: 0.42 }, PULLS, [-6, -23])],
    [60, isIn({ open: 0.92, fold: 0.55 }, PULLS, [-7, -24])],
    [90, isIn({ open: 0.97, fold: 0.6 }, PULLS, [-5, -24])],
    [50, isIn({ open: 1.1, fold: 0.8 }, PULLS, [-6, -25])],
    [50, isIn({ open: 1.2, fold: 0.95 }, PULLS, [-6, -25], 0)],
    [130, isIn({ open: 1.32, fold: 1.1 }, IS_GLAD, [-6, -27], 1)],
    [60, leaps({ open: 1.25, fold: 1.05 }, ['hide-peek', 14], { x: -3, y: -28 }, 2)],
    [60, leaps({ open: 1.2, fold: 1 }, ['hop-out', 6], { x: 0, y: -16 }, 3)],
    [50, leaps({ open: 1.1, fold: 0.95 }, ['hop-out', 9], { x: 0, y: -3, foot: 136 })],
    [60, cell => stands(cell, LANDS[0], shows({ open: 0.85, fold: 0.75 }))],
    [60, cell => stands(cell, LANDS[1], shows({ open: 0.5, fold: 0.4 }))],
    [60, cell => stands(cell, LANDS[2], shows({ open: 0.2, fold: 0.1 }))],
    [50, cell => stands(cell, LANDS[2], crack(CRACK_END))],
    [50, cell => stands(cell, LANDS[3], crack(34))],
    [50, cell => stands(cell, LANDS[3], crack(19))],
    [50, cell => stands(cell, LANDS[3], crack(9))],
    [60, cell => stands(cell, LANDS[3])],
  ];
}

// ---------------------------------------------------------------- knocks

/** The Dock's edge, under the floor he stands on: a door stands on it. */
const DOCK = 154;
/** A door of gray planks with a round top, in its frame, one character a square; only its bars have his colour. */
const DOOR_WIDE = 38, DOOR_HIGH = 44;
/** How far each of its upper rows stands in from its widest. */
const DOOR_IN = [13, 10, 8, 6, 5, 4, 3, 3, 2, 2, 1, 1, 1];
const LEAF = Array.from({ length: DOOR_HIGH }, (_, y) => Array.from({ length: DOOR_WIDE }, (_, x) => {
  const from = DOOR_IN[y] ?? 0;
  if (x < from || x >= DOOR_WIDE - from) return ' ';
  const isKnob = y > 20 && y < 25 && x > 31 && x < 36 && !((y === 21 || y === 24) && (x === 32 || x === 35));
  if (isKnob) return '.';
  if (y === 9 || y === 35) return 'i';
  if (y === 10 || y === 36) return 'm';
  return x % 9 === 1 || x === DOOR_WIDE - 1 ? 'e' : 'g';
}).join(''));
/** Where the doorway is in the cell, in squares. */
const DOOR = { left: 37, top: DOCK / UNIT - DOOR_HIGH };
const isDoorway = (x, y) => (LEAF[y]?.[x] ?? ' ') !== ' ';
/** What the back of each plank looks like, from the light it does not get. */
const BACK = { g: 'e', e: 'c', i: 'm', m: 'm', '.': '.' };
/** Where he raps, as high as his head: the plank there, from side to side, and how far above and below it bends. */
const SPOT = { left: 11, right: 18, y: 21, far: 8 };
const inDoorway = (x, y) => isDoorway(Math.floor(x / UNIT) - DOOR.left, Math.floor(y / UNIT) - DOOR.top);

/** The door, its leaf `wide` of its squares broad as it turns on its left side: below nothing it lies open beside the frame. Sunk by `down` squares, its planks pushed out by `gives` where he raps. */
function door(cell, { wide = DOOR_WIDE, down = 0, gives = 0, inside = () => {} } = {}) {
  const left = DOOR.left, top = DOOR.top + down, put = (x, y, colour) => (y + top) * UNIT < DOCK && square(cell, x + left, y + top, colour);
  const high = DOOR_HIGH + Math.max(0, -down);
  const layer = (isIn, colour) => {
    for (let y = -4; y < high; y++) for (let x = -4; x < DOOR_WIDE + 4; x++) if (isIn(x, y)) put(x, y, colour);
  };
  const near = (x, y, by) => [-by, 0, by].some(dx => [-by, 0, by].some(dy => Math.abs(dx) + Math.abs(dy) <= by && isDoorway(x + dx, Math.min(DOOR_HIGH - 1, y + dy))));
  layer((x, y) => near(x, y, 1) || near(x, y, 2) || near(x, y, 3), INK);
  layer((x, y) => near(x, y, 1) || near(x, y, 2), IVORY);
  layer((x, y) => (near(x, y, 1) || near(x, y, 2)) && x > DOOR_WIDE / 2 + 2 && !near(x, y, 1), STONE);
  layer((x, y) => isDoorway(x, Math.min(DOOR_HIGH - 1, y)), INK);
  inside(cell);
  const broad = Math.abs(wide), isOutside = wide < 0, leaf = new Map();
  for (let step = 0; step < broad; step++) {
    const from = Math.floor((step + 0.5) * DOOR_WIDE / broad);
    // Its free side is nearer to whoever looks, so it stands a little higher.
    const grows = Math.round((1 - broad / DOOR_WIDE) * 3 * step / broad);
    for (let y = -grows; y < high; y++) {
      const plank = LEAF[Math.min(DOOR_HIGH - 1, Math.max(0, Math.round(y + grows * (1 - y / DOOR_HIGH))))][from];
      if (plank !== ' ') leaf.set(`${isOutside ? -4 - step : step},${y}`, isOutside ? BACK[plank] : plank);
    }
  }
  if (broad < DOOR_WIDE) for (const at of leaf.keys()) {
    const [x, y] = at.split(',').map(Number);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, -1]]) if (isOutside || dx > 0) put(x + dx, y + dy, INK);
  }
  for (const [at, plank] of leaf) put(...at.split(',').map(Number), KEY[plank]);
  if (gives) for (let y = -SPOT.far; y <= SPOT.far; y++) {
    const bend = Math.round(gives * 1.3 * (1 - (y / SPOT.far) ** 2)), from = SPOT.left - bend, to = SPOT.right + bend;
    put(from - 1, SPOT.y + y, KEY.e);
    put(to + 1, SPOT.y + y, KEY.c);
    for (let x = from; x <= to; x++) put(x, SPOT.y + y, KEY[x === from && bend ? 'd' : x > to - bend ? 'e' : Math.abs(y) < SPOT.far - 2 ? 'p' : 'g']);
  }
}
/** A stroke of air, and the three beside the plank he raps on. */
const STROKE = { left: ['..   ', ' ..  ', '  .. ', '   ..'] };
const RAPS = [[['  ..', ' .. ', '..  '], 24, 11, 1, -1], [['...', '...'], 24, 19, 1, 0], [['..  ', ' .. ', '  ..'], 24, 25, 1, 1]];
const raps = (cell, far) => {
  for (const [rows, x, y, dx, dy] of RAPS) lay(cell, prop(rows), (DOOR.left + x + dx * far) * UNIT, (DOOR.top + y + dy * far) * UNIT);
};

function knocks() {
  const waits = (state = {}) => cell => door(cell, state);
  const rap = (gives, far) => cell => { door(cell, { gives }); raps(cell, far); };
  const looks = (wide, pose, x, y = 0) => cell => door(cell, { wide, inside: on => him(on, pose, { x, y, shown: inDoorway }) });
  const stepsOut = (wide, pose, y) => cell => { door(cell, { wide }); him(cell, pose, { y }); };
  return [
    [50, waits({ down: 30 })],
    [50, waits({ down: 12 })],
    [50, waits({ down: -1 })],
    [90, waits()],
    [60, rap(2, 0)],
    [50, rap(1, 1)],
    [110, waits()],
    [60, rap(2, 0)],
    [50, rap(1, 1)],
    [150, waits()],
    [50, looks(30, ['search', 9], 14)],
    [140, looks(24, ['search', 9], 1)],
    [60, looks(17, ['search', 7], 3)],
    [140, looks(15, ['search', 4], 12)],
    [60, looks(13, ['search', 6], 4)],
    [50, looks(5, ['search', 7], 2)],
    [60, looks(-8, ['picked-up', 21], 0, -2)],
    [60, stepsOut(-16, ['hop-out', 4], -4)],
    [60, stepsOut(-16, ['hop-out', 6], -6)],
    [50, stepsOut(-12, ['hop-out', 9], 0)],
    [60, cell => stands(cell, LANDS[0], waits({ wide: 8 }))],
    [60, cell => stands(cell, LANDS[1], waits({ wide: 28 }))],
    [50, cell => stands(cell, LANDS[2], waits())],
    [50, cell => stands(cell, LANDS[2], waits({ down: 9 }))],
    [50, cell => stands(cell, LANDS[3], waits({ down: 24 }))],
    [60, cell => stands(cell, LANDS[3])],
  ];
}

// ---------------------------------------------------------------- peeks

/** Above the floor line only: the Dock hides the rest of him. */
const aboveFloor = (x, y) => y < FLOOR;

function peeks() {
  const still = source('picked-up', 22), isHide = (x, y) => [STONE, IVORY].some(colour => sameColour(still, x, y, rgba(colour)));
  /** A flipper as it lies on the floor, laid on its edge from behind. */
  const paw = cut(still, (x, y) => x > 43 && x < 69 && y > 84 && !isHide(x, y)), other = flipped(paw);
  const hold = (cell, left, right) => {
    if (left !== null) lay(cell, paw, 22, AT + left, aboveFloor);
    if (right !== null) lay(cell, other, 92, AT + right, aboveFloor);
  };
  /** Of his tail nothing shows while he peeks: two flippers and a head are enough to read. */
  const peek = (pose, y, left = 0, right = left) => cell => {
    if (pose) him(cell, pose, { y, shown: (x, row) => row < FLOOR && x > AT + 42 });
    hold(cell, left, right);
  };
  const springs = (pose, y) => cell => him(cell, pose, { y, shown: aboveFloor });
  return [
    [50, peek(null, 0, 8, null)],
    [90, peek(null, 0, 0, null)],
    [50, peek(null, 0, 0, 8)],
    [110, peek(null, 0, 0, 0)],
    [50, peek(['search', 6], 50)],
    [50, peek(['search', 6], 40)],
    [50, peek(['search', 6], 31)],
    [50, peek(['search', 5], 26)],
    [150, peek(['search', 4], 25)],
    [50, peek(['search', 6], 25)],
    [50, peek(['search', 8], 25)],
    [150, peek(['search', 9], 25)],
    [50, peek(['search', 7], 29)],
    [50, peek(['search', 6], 42, 6)],
    [130, () => {}],
    [50, springs(['picked-up', 5], 34)],
    [50, springs(['picked-up', 5], -4)],
    [50, springs(['hide-peek', 14], -24)],
    [70, springs(['hide-peek', 14], -32)],
    [50, springs(['hop-out', 6], -28)],
    [50, springs(['hop-out', 7], -14)],
    [50, springs(['hop-out', 9], -2)],
    ...[60, 60, 60, 60].map((ms, at) => [ms, cell => stands(cell, LANDS[at])]),
  ];
}

// ---------------------------------------------------------------- floats

/** The umbrella before it opens, its stick below. */
const FOLDED = ['  i  ', '  i  ', ' .i. ', ' .i. ', ' .i. ', ' .i. ', '..i..', '..i..', '..i..', '..i..', 'iiiii', ' iii ', '  .  ', '  .  ', '  .  ', '  .  ', '  .  ', '  .  ', '  .  ', '  .  '];
const HALF_OPEN = [
  '      i      ', '     ...     ', '    .....    ', '   .......   ', '   .......   ', '  .........  ', '  .........  ', ' ........... ', ' ........... ',
  '.............', 'iiiiiiiiiiiii', 'ii  iiii   ii', '      .      ', '      .      ', '      .      ', '      .      ', '      .      ', '      .      ',
];
const RUSH = { long: ['i', 'i', 'i', 'i', 'i', 'i', 'i', 'i', 'i'], short: ['i', 'i', 'i', 'i', 'i'] };
/** Where in his cell the umbrella's stick goes through his raised flipper. */
const HAND = { x: 98, y: 57 };

/** How steep the cloth gets with each step to the left. */
const STEEP = 0.022;
/** The umbrella of his rainy day, its drops left out, its stick light up to the cloth and longer, so that it clears his head. To the right it leans by that clip's own eleven steps, to the left, which no clip has, by whole columns and rows set lower and aside. */
function umbrella(lean) {
  const day = alone(source('rainy-day', Math.max(0, lean))), cutAt = 66, longer = 16, out = empty(SOURCE, SOURCE), isInk = (x, y) => INKS.some(ink => sameColour(day, x, y, rgba(ink)));
  const outline = Array.from({ length: SOURCE }, (_, x) => { for (let y = 0; y < cutAt; y++) if (isInk(x, y)) return y; return cutAt; });
  lay(out, day, 0, 0, (x, y) => y >= outline[x] && (y < 60 || (x >= 84 && y < cutAt && (x >= 90 || isInk(x, y)))));
  const stick = Array.from({ length: SOURCE }, (_, x) => x).filter(x => x >= 86 && x <= 97 && day.data[((cutAt - 1) * SOURCE + x) * 4 + 3]), foot = Math.floor((stick[0] + stick.at(-1)) / 2);
  // Where the stick meets the cloth, which moves a little as it leans.
  const top = Math.round(89 + Math.max(0, lean) * 0.4);
  let hem = 60;
  while (![INDIGO, MUTED].some(colour => sameColour(day, top, hem, rgba(colour)))) hem--;
  // From the hand up to the cloth: two pixels of light between two of outline at each side.
  for (let y = hem + 1; y < cutAt + longer; y++) {
    const x = y >= cutAt ? foot : Math.round(top + (foot - top) * (y - hem) / (cutAt - hem));
    for (let column = x - 2; column <= x + 3; column++) out.data.set(rgba(column < x || column > x + 1 ? INK : IVORY), (y * SOURCE + column) * 4);
  }
  if (lean >= 0) return out;
  const leaned = empty(SOURCE, SOURCE), pivot = cutAt - 4;
  for (let y = 0; y < SOURCE; y++) for (let x = 0; x < SOURCE; x++) {
    const fromX = y < pivot ? x - Math.round((pivot - y) * STEEP * lean * 0.6) : x, fromY = y < pivot ? y - Math.round((fromX - foot) * STEEP * lean) : y;
    if (fromX < 0 || fromY < 0 || fromX >= SOURCE || fromY >= SOURCE || (y < pivot && fromY >= pivot && Math.abs(fromX - foot) > 6)) continue;
    const from = (fromY * SOURCE + fromX) * 4;
    leaned.data.set(out.data.subarray(from, from + 4), (y * SOURCE + x) * 4);
  }
  return leaned;
}

function floats() {
  const grip = flipper(source('call-out', 11), [86, 48, 110, 70]);
  /** The raised flipper hid one of his whiskers. */
  const whisker = cut(source('call-out', 11), (x, y) => x >= 80 && x <= 88 && y >= 73 && y <= 76 && INKS.some(ink => sameColour(source('call-out', 11), x, y, rgba(ink))));
  const falls = (y, lines) => cell => {
    for (const [x, top, kind] of lines) lay(cell, prop(RUSH[kind], { ring: false }), x, top);
    him(cell, ['call-out', 3], { x: -3, y });
  };
  /** He hangs on it: the stick behind his flipper, both where the swing has them. */
  const hangs = (tilt, x, y, pose = ['call-out', 11]) => cell => {
    him(cell, pose, { x, y });
    lay(cell, whisker, AT + x, AT + y - 5);
    lay(cell, umbrella(tilt), AT + x + 7, AT + y - 24);
    lay(cell, grip, AT + x, AT + y);
  };
  const holds = (rows, at, x, y, pose = ['call-out', 11]) => cell => {
    const shut = prop(rows);
    him(cell, pose, { x, y });
    if (pose[1] === 11) lay(cell, whisker, AT + x, AT + y - 5);
    lay(cell, shut, AT + x + HAND.x - shut.w / 2, AT + y + at);
    if (pose[1] === 11) lay(cell, grip, AT + x, AT + y);
  };
  /** The air strikes the cloth as it opens. */
  const jerks = (cell, far) => { for (const [rows, x, way] of [[STROKE.left, 90, -1], [mirrored(STROKE.left), 172, 1]]) lay(cell, prop(rows), x + way * far * UNIT, 28 - far * UNIT); };
  const grounded = draw => cell => { shade(cell); draw(cell); };
  /** On the floor he still holds it while it shuts and leans over his head to the back. */
  const shuts = cell => {
    const cloth = 12, shut = prop([...leaning(HALF_OPEN.slice(0, cloth), -4), ...HALF_OPEN.slice(cloth).map(row => `    ${row}`)]);
    stands(cell, ['call-out', 11]);
    lay(cell, whisker, AT, AT - 5);
    lay(cell, shut, AT + HAND.x - 11 * UNIT, AT + 14);
    lay(cell, grip, AT, AT);
  };
  /** The app swings him to the left, to the right and to the left again: the cloth leans the way he goes, most where he goes fastest. */
  const swing = [[-6, -4], [-5, -2], [-3, -2], [1, -3], [4, -2], [5, 0], [4, 0], [2, -1], [-1, -2], [-5, -1], [-6, 0], [-5, 0], [-2, 0]];
  return [
    [60, falls(0, [[66, 40, 'long'], [104, 18, 'long'], [142, 48, 'short']])],
    [60, falls(1, [[74, 26, 'long'], [112, 34, 'short'], [150, 40, 'long']])],
    [60, falls(0, [[66, 44, 'short'], [120, 20, 'long'], [142, 30, 'long']])],
    [60, falls(1, [[82, 20, 'long'], [104, 36, 'short'], [150, 48, 'short']])],
    [50, holds(FOLDED, 12, 0, 2)],
    [50, holds(HALF_OPEN, 14, 0, 2)],
    [70, cell => { hangs(-2, 0, -10)(cell); jerks(cell, 0); }],
    [60, cell => { hangs(-4, 0, -7)(cell); jerks(cell, 2); }],
    ...swing.map(([lean, y]) => [80, hangs(lean, 0, y)]),
    [60, grounded(hangs(0, 0, 0))],
    [60, shuts],
    [50, cell => stands(cell, LANDS[1], on => lay(on, prop(leaning(FOLDED, -4)), 82, 76))],
    [50, cell => stands(cell, LANDS[2], on => lay(on, prop(leaning(FOLDED, -4)), 78, 96))],
    [60, cell => stands(cell, LANDS[3])],
  ];
}

// ---------------------------------------------------------------- box

/** A parcel of gray paper: its lid, its bow and one row of its sides, shaded to the foot; ribbon down its middle. */
const LID = ['d'.repeat(21) + 'iiiiii' + 'd'.repeat(21), 'd'.repeat(21) + 'iiiiii' + 'd'.repeat(21), 'd'.repeat(21) + 'iiiiii' + 'd'.repeat(21), 'g'.repeat(21) + 'mmmmmm' + 'g'.repeat(21)];
const SIDES_HIGH = 25;
const WALL = Array.from({ length: SIDES_HIGH }, (_, y) => {
  const paper = y < 2 ? 'e' : y > 21 ? 'e' : 'g';
  return paper.repeat(20) + (y < 2 ? 'mmmmmm' : 'iiiiim') + paper.repeat(20);
});
const BOW = ['iii         iii', 'iiiii     iiiii', 'iimiiii.iiiimii', 'iimmiii.iiimmii', 'iiiii  .  iiiii', 'iii   i i   iii', '     ii ii     '];
/** Its left end lower by so many squares: it lies on a slope. */
const tipped = (rows, by) => Array.from({ length: rows.length + by }, (_, y) => Array.from({ length: rows[0].length }, (_, x) => rows[y - Math.round(by * (rows[0].length - 1 - x) / (rows[0].length - 1))]?.[x] ?? ' ').join(''));
/** Half a wall fallen outwards: fewer rows, leaning more. */
const falling = (side, high, by) => {
  const half = Array.from({ length: high }, (_, y) => WALL[Math.floor(y * SIDES_HIGH / high)].slice(side === 'left' ? 0 : 23, side === 'left' ? 23 : 46));
  const shift = y => Math.round(by * (high - 1 - y) / Math.max(1, high - 1));
  return half.map((row, y) => (side === 'left' ? ' '.repeat(by - shift(y)) + row : ' '.repeat(shift(y)) + row));
};

function box() {
  const crown = (body, at = 0) => { for (let y = 0; ; y++) for (let x = at; x < (at ? at + 1 : SOURCE); x++) if (body.data[(y * SOURCE + x) * 4 + 3]) return y; };
  const mid = WIDE / 2, wallTop = FLOOR - SIDES_HIGH * UNIT - 2 * UNIT;
  /** The parcel shut, or its lid up by `gap` squares with him looking out between. */
  const parcel = ({ y = 0, lean = 0, flat = 0, gap = 0, pose } = {}) => cell => {
    const wall = WALL.slice(flat), top = wallTop + flat * UNIT + y, lid = top - (LID.length + gap) * UNIT;
    const walls = prop(leaning(wall, lean)), lidProp = prop(LID), bow = prop(BOW), over = Math.round(lean * 1.2) * UNIT;
    if (gap) {
      const body = untailed(alone(source(...pose)), { from: 34 }), x = -12;
      // The lid rides on the top of his head; the parcel's side hides him from the nose down, and his tail is in it.
      lay(cell, body, AT + x, lid + 10 - crown(body), (column, row) => row < top + 2);
    }
    lay(cell, walls, mid - 24 * UNIT - 4 * UNIT, top);
    lay(cell, lidProp, mid - 25 * UNIT + over, lid);
    lay(cell, bow, mid - bow.w / 2 + over, lid - bow.h + 2 * UNIT);
  };
  const halves = (cell, high, by, out) => {
    const left = prop(falling('left', high, by)), right = prop(falling('right', high, by)), top = FLOOR - left.h;
    lay(cell, left, mid - 23 * UNIT - by * UNIT - out, top);
    lay(cell, right, mid - UNIT + out, top);
  };
  const flies = (cell, lidAt, bowAt, isBeside = false) => {
    if (lidAt) lay(cell, prop(leaning(LID, lidAt[2])), mid - 29 * UNIT + lidAt[0], lidAt[1], (x, y) => y < FLOOR && (!isBeside || x > AT + 110));
    if (bowAt) { const bow = prop(BOW); lay(cell, bow, mid - bow.w / 2 + bowAt[0], bowAt[1]); }
  };
  const bursts = (pose, at, high, by, out, lidAt, bowAt, isInFront) => cell => {
    if (!isInFront) halves(cell, high, by, out);
    flies(cell, lidAt);
    him(cell, pose, at);
    if (isInFront) halves(cell, high, by, out);
    flies(cell, null, bowAt);
  };
  /** He stands with the bow over column `at` of his cell, `over` pixels from touching him there. */
  const wears = (pose, { at = 78, over = 0, tip = 0, lidAt }) => cell => {
    const bow = prop(tipped(BOW, tip)), body = alone(source(...pose));
    stands(cell, pose, on => flies(on, lidAt, null, true));
    lay(cell, bow, AT + at - bow.w / 2, AT + crown(body, at) + UNIT - over - bow.h + tip * UNIT / 2);
  };
  const falls = lines => cell => {
    for (const [x, top, kind] of lines) lay(cell, prop(RUSH[kind], { ring: false }), x, top);
    parcel()(cell);
  };
  return [
    [140, falls([[70, 44, 'long'], [140, 30, 'short'], [158, 52, 'long']])],
    [140, falls([[62, 56, 'short'], [98, 26, 'long'], [148, 40, 'long']])],
    [140, falls([[76, 34, 'long'], [128, 24, 'short'], [158, 60, 'short']])],
    [60, parcel({ flat: 4 })],
    [50, parcel({ y: -6 })],
    [60, parcel()],
    [50, parcel({ lean: -3 })],
    [50, parcel()],
    [50, parcel({ lean: 3 })],
    [50, parcel({ lean: -2 })],
    [50, parcel({ gap: 9, pose: ['search', 6] })],
    [150, parcel({ gap: 20, pose: ['search', 4] })],
    [150, parcel({ gap: 20, pose: ['search', 9] })],
    [50, parcel({ flat: 2 })],
    [70, parcel({ flat: 4 })],
    [50, bursts(['hide-peek', 14], { x: -5, y: -10 }, 22, 4, 0, [0, 26, 2], [0, 12], true)],
    [60, bursts(['hide-peek', 14], { x: -4, y: -26 }, 15, 9, 8, [14, 10, 6], [2, 2], false)],
    [60, bursts(['hop-out', 6], { x: -2, y: -20 }, 8, 10, 14, [34, 30, 8], [3, 8], false)],
    [50, bursts(['hop-out', 9], { x: 0, y: -4 }, 3, 2, 22, [44, 78, 6], [4, 32], false)],
    [60, wears(LANDS[0], { over: 14, lidAt: [48, 124, 3] })],
    [60, wears(LANDS[1], { lidAt: [50, 142, 0] })],
    [140, wears(LANDS[3], {})],
    [50, wears(LANDS[1], { at: 56, tip: 3 })],
    [50, wears(LANDS[2], { at: 30, over: -4, tip: 4 })],
    [60, cell => { stands(cell, LANDS[3]); lay(cell, prop(tipped(BOW, 3)), 32, 130, (x, y) => y < FLOOR); }],
    [60, cell => stands(cell, LANDS[3])],
  ];
}

// ---------------------------------------------------------------- the roll

/** A quarter turn to the left moves each pixel whole. */
function turned(cell, quarters) {
  let out = cell;
  for (let i = 0; i < quarters; i++) {
    const from = out, size = from.w;
    out = empty(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) out.data.set(from.data.subarray((y * size + x) * 4, (y * size + x + 1) * 4), ((size - 1 - x) * size + y) * 4);
  }
  return out;
}

/** The box of his head and body, without flippers, tail and outline. */
function bodyOf(cell) {
  const skin = [STONE, SHADE, IVORY].map(rgba);
  const body = alone(cut(cell, (x, y) => skin.some(colour => sameColour(cell, x, y, colour))));
  const box = { left: cell.w, right: 0, bottom: 0 };
  for (let y = 0; y < cell.h; y++) for (let x = 0; x < cell.w; x++) {
    if (body.data[(y * cell.w + x) * 4 + 3]) Object.assign(box, { left: Math.min(box.left, x), right: Math.max(box.right, x), bottom: Math.max(box.bottom, y) });
  }
  return box;
}

/** His somersault turns to the right. To the left it runs backwards, and a cell a quarter on fills each place where the turn leaps. */
const ROLL = [[19, 0], [18, 0], [17, 0], [6, 1], [16, 0], [19, 1], [14, 0], [13, 0], [12, 0], [19, 2], [10, 0], [9, 0], [8, 0], [18, 3], [6, 0], [5, 0]];
/** He hops as his tail comes under him. */
const HOP = [0, 6, 12, 17, 20, 20, 17, 11, 5];
function rolls() {
  const middle = ({ left, right }) => (left + right) / 2, upright = middle(bodyOf(source('picked-up', 22)));
  return ROLL.map(([index, quarters], at) => [at < 2 ? 60 : 65, cell => {
    const him = turned(source('somersault', index), quarters), body = bodyOf(him);
    lay(cell, him, AT + Math.round(upright - middle(body)), FLOOR - 3 - body.bottom - (HOP[at] ?? 0));
  }]);
}

const ENTRANCES = { rolls, tears, knocks, peeks, floats, box };

/** Write a sheet for each entrance, and answer how long each of its cells shows. */
export async function buildMoruEntrances(folder = `${ROOT}/entrances`) {
  await mkdir(folder, { recursive: true });
  await load(['picked-up', 'hide-peek', 'hop-out', 'search', 'rainy-day', 'call-out', 'somersault']);
  const times = {};
  for (const [name, author] of Object.entries(ENTRANCES)) {
    const keys = author(), sheet = empty(WIDE * keys.length, HIGH);
    keys.forEach(([, draw], index) => {
      const cell = empty(WIDE, HIGH);
      draw(cell);
      for (let y = 0; y < HIGH; y++) sheet.data.set(cell.data.subarray(y * WIDE * 4, (y + 1) * WIDE * 4), (y * sheet.w + index * WIDE) * 4);
    });
    times[name] = keys.map(([ms]) => ms);
    await sharp(Buffer.from(sheet.data.buffer), { raw: { width: sheet.w, height: HIGH, channels: 4 } }).png({ compressionLevel: 9 }).toFile(`${folder}/moru-${name}.png`);
  }
  return times;
}
