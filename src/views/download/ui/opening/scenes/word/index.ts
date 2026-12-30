import { between, clamp, easeInOut, easeOut, mix, smooth } from '../../../../lib/scene/easing';
import type { MountScene, ScenePointer } from '../../../../lib/scene/scene';
import { element, paintedCanvas } from '../element';
import { context, fit, layGrain, mixColor, NO_BOX, offscreen, ramp, sprite, type Rgb } from '../light';
import { floorShadow } from './floor-shadow';
import { drawLine, lineWidth, soften, type Line } from './lettering';
import styles from './word.module.css';

const TOTAL_MS = 3700;
/** When the lamp before the word goes out, and when the one behind it comes on, in seconds. */
const LAMP_OUT = 0.75;
const LAMP_BEHIND = 1.62;

const HAZE = [
  [0, 255, 226, 158, 1],
  [0.12, 253, 200, 104, 0.86],
  [0.28, 238, 158, 56, 0.56],
  [0.46, 196, 110, 32, 0.28],
  [0.66, 128, 66, 20, 0.11],
  [0.84, 72, 36, 12, 0.03],
  [1, 40, 20, 8, 0],
] as const;
const CORE = [
  [0, 255, 226, 190, 0.7],
  [0.2, 240, 176, 120, 0.5],
  [0.5, 190, 112, 56, 0.2],
  [1, 90, 44, 20, 0],
] as const;

/** The word from its top to its foot: lit from the front, unlit, and with the lamp behind it. */
const WORD_INK: readonly { at: number; front: Rgb; unlit: Rgb; behind: Rgb }[] = [
  { at: 0, front: [250, 248, 242], unlit: [30, 29, 27], behind: [20, 16, 13] },
  { at: 0.62, front: [238, 235, 227], unlit: [24, 23, 22], behind: [30, 21, 13] },
  { at: 1, front: [208, 204, 194], unlit: [20, 19, 18], behind: [74, 44, 18] },
];
const SHADOW = '#0b0603';
const FEET = [
  [0, 11, 6, 3, 1],
  [0.4, 11, 6, 3, 0.45],
  [1, 11, 6, 3, 0],
] as const;
/** The rim of the letters while the lamp is behind them, from the lamp outwards. */
const BURNING_EDGE = [
  [0, 255, 243, 210, 1],
  [0.45, 255, 200, 100, 0.75],
  [1, 190, 106, 36, 0.34],
] as const;

/**
 * "All done." stands there, whole. Then the light goes round behind it, and the shadow it throws on
 * the floor turns into what was left out.
 */
export const mount: MountScene = (stage, { text, textBottom }) => {
  const canvas = paintedCanvas(styles.canvas);
  const leftOut = element(
    'p',
    styles.leftOut,
    element('span', 'sr-only', `${text('word')} `),
    element('b', undefined, text('left')),
    element('span', 'sr-only', `${text('leftWhat')} `),
    text('leftWhy'),
  );
  stage.append(canvas, element('p', styles.said, text('saidWhen')), leftOut);
  layGrain(canvas);
  const paint = context(canvas);
  const family = getComputedStyle(leftOut).fontFamily;
  const wordLine: Line = { text: text('word'), family, tracking: -0.04 };
  const truthLine: Line = { text: text('leftWhat'), family, tracking: -0.02 };
  const haze = sprite(HAZE, 512);
  const core = sprite(CORE);

  /** Everything that depends on the stage's size, made again only when that changes. */
  function lay({ width, height, dpr }: typeof box) {
    const top = textBottom() + 54;
    const room = height - 50 - top;
    const wanted = Math.min(width - 110, 840 * clamp(height / 900, 0.86, 1.16));
    const size = Math.min((100 * wanted) / lineWidth(wordLine, 100), room * 0.5);
    const word = drawLine(wordLine, size, dpr, '#fff');
    const rim = drawLine(wordLine, size, dpr, '#fff', 1.7).canvas;
    const tall = word.foot - word.head;
    const depth = Math.min(room - tall - 58, size * 0.86);
    const floor = Math.round(top + 8 + tall + Math.max(0, room - tall - depth - 62) * 0.4);
    stage.style.setProperty('--word-said-top', `${Math.round(floor - tall - 44)}px`);
    stage.style.setProperty('--word-left-out-top', `${Math.round(floor + depth + 20)}px`);

    const truthSize = Math.min((100 * word.advance) / lineWidth(truthLine, 100), size * 0.62);
    const truth = drawLine(truthLine, truthSize, dpr, SHADOW);
    const mirrored = offscreen(word.canvas.width, word.canvas.height);
    const flip = context(mirrored);
    flip.translate(0, mirrored.height);
    flip.scale(1, -1);
    flip.drawImage(word.canvas, 0, 0);
    flip.globalCompositeOperation = 'source-in';
    flip.fillStyle = SHADOW;
    flip.fillRect(0, 0, mirrored.width, mirrored.height);

    return {
      word,
      rim,
      tall,
      depth,
      floor,
      feet: feetOf(word.canvas, Math.max(0, Math.round((word.foot - 2) * dpr)), 15 * dpr),
      own: { softer: soften(mirrored, 4), from: mirrored.height / dpr - word.foot, to: mirrored.height / dpr - word.head },
      truth: { softer: soften(truth.canvas, 4), advance: truth.advance, from: truthSize * 0.14, to: truthSize * 1.2 },
      shadow: floorShadow({ width: Math.min(width, word.advance * 1.5), depth, dpr }),
      // Kept from frame to frame: two pictures the size of the word are too much to make each time.
      litRim: offscreen(rim.width, rim.height),
      litWord: offscreen(word.canvas.width, word.canvas.height),
    };
  }

  let box = NO_BOX;
  let laid: ReturnType<typeof lay> | null = null;

  function draw(ms: number, pointer?: ScenePointer) {
    const next = fit(canvas, stage, box);
    if (next !== box || !laid) {
      box = next;
      laid = lay(box);
    }
    const { width, height, dpr } = box;
    const { word, rim, tall, depth, floor, feet, own, truth, shadow, litRim, litWord } = laid;
    const t = ms / 1000;
    const front = 1 - smooth(between(t, LAMP_OUT, LAMP_OUT + 0.38));
    const behind = easeOut(between(t, LAMP_BEHIND, LAMP_BEHIND + 0.8));
    const reach = easeOut(between(t, LAMP_BEHIND + 0.04, LAMP_BEHIND + 0.7));
    const turned = easeInOut(between(t, LAMP_BEHIND + 0.5, LAMP_BEHIND + 1.15));
    const lean = pointer ? pointer.k * clamp((pointer.x - width / 2) / (width / 2), -1, 1) : 0;
    const lampX = width / 2 + lean * word.advance * 0.32;
    const lampY = floor - tall * 0.42;
    const wordX = width / 2 - word.advance / 2 - word.pad;
    const wordY = floor - word.foot;

    paint.setTransform(dpr, 0, 0, dpr, 0, 0);
    paint.globalAlpha = 1;
    paint.globalCompositeOperation = 'source-over';
    paint.clearRect(0, 0, width, height);

    paint.globalCompositeOperation = 'lighter';
    if (behind > 0) {
      // One light on two surfaces: the wall behind the word, then the floor before it.
      const [wallX, wallY] = [word.advance * 1.04, tall * 1.75];
      within(paint, 0, 0, width, floor, () => {
        paint.globalAlpha = 0.95 * behind;
        paint.drawImage(haze, lampX - wallX, lampY - wallY, wallX * 2, wallY * 2);
      });
      const [floorX, floorY] = [word.advance * 1.12, depth * 1.62 * mix(0.5, 1, reach)];
      within(paint, 0, floor, width, height - floor, () => {
        paint.globalAlpha = behind;
        paint.drawImage(haze, lampX - floorX, floor - floorY, floorX * 2, floorY * 2);
        paint.globalAlpha = 0.4 * behind;
        paint.drawImage(core, lampX - floorX * 0.8, floor - floorY * 0.7, floorX * 1.6, floorY * 1.4);
      });
    }
    if (front > 0) {
      paint.globalAlpha = 0.1 * front;
      paint.drawImage(haze, width / 2 - word.advance * 0.6, floor - 26, word.advance * 1.2, 52);
    }
    paint.globalCompositeOperation = 'source-over';

    const shear = -lean * word.advance * 0.2;
    shadow.lay(paint, own.softer, { blur: mix(0.6, 3.4, turned), from: own.from, to: own.to, length: reach, shear, near: 0.99, far: 1.12 }, behind * (1 - turned), width / 2, floor + 2);
    const spread = (word.advance / truth.advance) * 0.96;
    shadow.lay(
      paint,
      truth.softer,
      { blur: mix(3.6, 0, smooth(turned)), from: truth.from, to: truth.to, length: 1, shear, near: spread, far: 1.1 * spread },
      behind * smooth(turned),
      width / 2,
      floor + 2,
    );

    if (behind > 0) {
      // The shadow begins at the letters themselves and is darkest there.
      paint.globalAlpha = 0.9 * behind;
      paint.drawImage(feet, wordX, floor - 0.5, word.canvas.width / dpr, feet.height / dpr);
      paint.globalCompositeOperation = 'lighter';
      const [x, y] = [(lampX - wordX) * dpr, (lampY - wordY) * dpr];
      tint(litRim, rim, ramp(context(litRim).createRadialGradient(x, y, 0, x, y, word.advance * 0.62 * dpr), 1, BURNING_EDGE));
      paint.globalAlpha = behind;
      paint.drawImage(litRim, wordX, wordY, litRim.width / dpr, litRim.height / dpr);
      paint.globalCompositeOperation = 'source-over';
    }

    const ink = context(litWord).createLinearGradient(0, word.head * dpr, 0, word.foot * dpr);
    for (const { at, front: lit, unlit, behind: dark } of WORD_INK) {
      const rest = unlit.map((part, index) => mix(part, dark[index]!, behind)) as unknown as Rgb;
      ink.addColorStop(at, mixColor(rest, lit, front));
    }
    tint(litWord, word.canvas, ink);
    paint.globalAlpha = 1;
    paint.drawImage(litWord, wordX, wordY, litWord.width / dpr, litWord.height / dpr);

    const told = easeOut(between(t, LAMP_BEHIND + 1.15, LAMP_BEHIND + 1.7));
    leftOut.style.opacity = told.toFixed(3);
    leftOut.style.transform = `translateY(${((1 - told) * 8).toFixed(1)}px)`;
  }

  return { total: TOTAL_MS, draw };
};

function within(paint: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, draw: () => void) {
  paint.save();
  paint.beginPath();
  paint.rect(x, y, width, height);
  paint.clip();
  draw();
  paint.restore();
}

/** Fills the shape of `mask` with a gradient, on a canvas of the same size. */
function tint(target: HTMLCanvasElement, mask: HTMLCanvasElement, fill: CanvasGradient) {
  const draw = context(target);
  draw.globalCompositeOperation = 'source-over';
  draw.clearRect(0, 0, target.width, target.height);
  draw.drawImage(mask, 0, 0);
  draw.globalCompositeOperation = 'source-in';
  draw.fillStyle = fill;
  draw.fillRect(0, 0, target.width, target.height);
}

/** The lowest row of the letters drawn out over the floor, dark at the letters and gone at its end. */
function feetOf(word: HTMLCanvasElement, row: number, depth: number): HTMLCanvasElement {
  const feet = offscreen(word.width, depth);
  const draw = context(feet);
  draw.imageSmoothingEnabled = false;
  draw.drawImage(word, 0, row, feet.width, 1, 0, 0, feet.width, feet.height);
  draw.globalCompositeOperation = 'source-in';
  draw.fillStyle = ramp(draw.createLinearGradient(0, 0, 0, feet.height), 1, FEET);
  draw.fillRect(0, 0, feet.width, feet.height);
  return feet;
}
