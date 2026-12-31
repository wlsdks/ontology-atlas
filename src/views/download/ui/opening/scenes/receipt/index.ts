import { between, clamp, easeOut, mix, smooth } from '../../../../lib/scene/easing';
import type { Scene, ScenePointer, SceneSurroundings, SceneText } from '../../../../lib/scene/scene';
import { element, paintedCanvas } from '../element';
import { context, fit, layGrain, NO_BOX, offscreen, sprite } from '../light';
import { bendSlip, type SlipPoint } from './bend';
import { bentSheet } from './bent-sheet';
import { printing } from './printing';
import styles from './receipt.module.css';
import { ADDED, REMOVED, slipOf } from './slip-lines';

/** Below this height of the stage the slip is shorter. */
const SHORT_STAGE = 860;
/** Below this width of the stage, a phone's, it is narrower. */
const NARROW_STAGE = 560;
/** How far the machine's top reaches above its front. */
const MACHINE_TOP = 26;
/** The slot lies this far above the machine's front. */
const SLOT_ABOVE = 15;
/** Less room than this between the words and the slot, and the slip keeps only what was left out. */
const BRIEF_ROOM = 206;
/** What is left of the room's lamp once the slip burns. */
const LAMP_LOW = 0.34;
/** How long the light takes to come through the paper, in seconds. */
const LIGHT_COMES = 0.55;

const WALL_LIGHT = [
  [0, 58, 56, 50, 1],
  [0.3, 40, 39, 35, 0.9],
  [0.6, 24, 24, 22, 0.5],
  [0.85, 15, 15, 14, 0.14],
  [1, 11, 11, 10, 0],
] as const;
const BURNING = [
  [0, 255, 206, 120, 0.9],
  [0.1, 250, 184, 84, 0.6],
  [0.26, 232, 146, 48, 0.3],
  [0.5, 176, 98, 26, 0.12],
  [0.78, 96, 48, 14, 0.03],
  [1, 60, 28, 8, 0],
] as const;

/** The finished slip by itself, as it stands on the stage: its picture, and its place in the stage's pixels. */
export interface TornSlip {
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The receipt, whose slip can be taken out of the machine. */
export interface ReceiptScene extends Scene {
  /** When the whole slip is out; the light comes after it. */
  readonly printedMs: number;
  /** When the light has come through the paper; nothing changes after it. */
  readonly litMs: number;
  /** When what was left out can be read and no line lies half in the slot. */
  readonly restsMs: number;
  /** How much of the slip is out at an instant, from 0 to 1, and the instant at which so much is out. */
  outAt(ms: number): number;
  whenOut(share: number): number;
  /** The lit slip as a picture of its own. */
  tear(): TornSlip;
  /** The slip no longer trembles as the printer pushes: a finger pulls it. */
  steady(): void;
  /** Whether the slip is drawn, or only the machine it came from. */
  holdSlip(isHeld: boolean): void;
}

/**
 * The report as a till slip. It is printed line by line; then the lamp goes down, and the line that
 * was left out burns through the paper from behind.
 */
export const mount = (stage: HTMLElement, { text, textBottom }: SceneSurroundings): ReceiptScene => {
  const canvas = paintedCanvas(styles.canvas);
  const start = element('span', styles.start, text('start'));
  const elapsed = element('span', styles.elapsed);
  // Both are part of the picture: one is no button, and the other changes with every frame.
  for (const part of [start, elapsed]) part.setAttribute('aria-hidden', 'true');
  const setup = element('div', styles.setup, element('b', undefined, text('agent')), element('span', undefined, text('branch')));
  const machine = element('div', styles.machine, element('p', styles.task, text('task')), setup, start, elapsed);
  stage.append(canvas, element('p', 'sr-only', spokenSlip(text)), machine);
  layGrain(canvas);
  const paint = context(canvas);
  const wall = sprite(WALL_LIGHT, 512);
  const fire = sprite(BURNING, 512);

  const room = stage.getBoundingClientRect();
  const slip = slipOf(text, {
    short: room.height < SHORT_STAGE,
    narrow: room.width < NARROW_STAGE,
    brief: machine.offsetTop - SLOT_ABOVE - textBottom() - 16 < BRIEF_ROOM,
  });
  const { doneMs, lengthAt, msAt } = printing(slip.lines);
  const done = doneMs / 1000;
  const lampDown = done + 0.12;
  const burnsAt = done + 0.72;

  /** Everything that depends on the stage's size, made again only when that changes. */
  function lay({ width, dpr }: typeof box) {
    const slotY = machine.getBoundingClientRect().top - stage.getBoundingClientRect().top - SLOT_ABOVE;
    const lid = machine.offsetWidth;
    const scale = clamp(Math.min((slotY - textBottom() - 16) / (slip.length * 0.955), (lid - 40) / slip.width), 0.62, 1.2);
    return { slot: { x: width / 2, y: slotY }, scale, lid, sheet: bentSheet({ slip, face: getComputedStyle(canvas).fontFamily, scale, dpr }) };
  }

  let box = NO_BOX;
  let laid: ReturnType<typeof lay> | null = null;
  let isHeld = true;
  let trembles = 1;

  /** The button is pressed and gives way to how long the agent has been at it. */
  function drawMachine(ms: number, lamp: number, burn: number) {
    const pressed = between(ms, 120, 200) - between(ms, 220, 300);
    start.style.transform = `scale(${1 - 0.06 * pressed})`;
    start.style.opacity = String(1 - between(ms, 240, 320));
    elapsed.style.opacity = String(between(ms, 320, 400));
    const minutes = Math.max(1, Math.round(18 * between(ms / 1000, 0.34, done)));
    const label = ms < doneMs ? text('minutes', { minutes }) : text('took');
    if (elapsed.textContent !== label) elapsed.textContent = label;
    machine.style.setProperty('--receipt-burn', burn.toFixed(3));
    machine.style.filter = lamp < 1 ? `brightness(${mix(0.8, 1, lamp).toFixed(3)})` : '';
  }

  function fitted() {
    const next = fit(canvas, stage, box);
    if (next !== box || !laid) {
      box = next;
      laid = lay(box);
    }
    return { ...box, ...laid };
  }

  function draw(ms: number, pointer?: ScenePointer) {
    const { width, height, dpr, slot, scale, lid, sheet } = fitted();
    const t = ms / 1000;
    const lamp = mix(1, LAMP_LOW, smooth(between(t, lampDown, lampDown + 0.45)));
    const spread = between(t, burnsAt, burnsAt + LIGHT_COMES);
    const burn = easeOut(spread);
    const out = lengthAt(ms);
    const paperWidth = slip.width * scale;

    paint.setTransform(dpr, 0, 0, dpr, 0, 0);
    paint.globalCompositeOperation = 'source-over';
    paint.clearRect(0, 0, width, height);

    paint.globalAlpha = mix(0.62, 1, easeOut(between(t, 0, 0.3))) * lamp;
    paint.drawImage(wall, slot.x - 660, slot.y - slip.length * scale * 0.42 - 470, 1320, 940);

    const points = bendSlip({
      out,
      full: slip.length,
      width: slip.width,
      slotX: slot.x,
      slotY: slot.y,
      scale,
      lean: pointer ? pointer.k * clamp((pointer.x - width / 2) / (width / 2), -1, 1) : 0,
      lift: pointer ? pointer.k * clamp((slot.y - pointer.y) / (slip.length * scale)) : 0,
      // It trembles as it is pushed, and once more when the last push ends.
      shake: trembles * (t > done ? Math.exp(-(t - done) * 5) * Math.sin((t - done) * 21) * 2.2 : Math.sin(out * 0.21) * 0.8),
    });
    if (isHeld) castShadow(paint, points.at(-1)!, slot, paperWidth, 0.085 * lamp);

    const burnFoot = (points.find(({ place }) => place <= slip.burnFoot) ?? points[0]!).y;
    const burnTop = (points.find(({ place }) => place <= slip.burnTop) ?? points.at(-1)!).y;
    const burnMiddle = (burnTop + burnFoot) / 2;
    if (burn > 0) {
      // Light from behind the paper reaches the wall before it reaches anyone.
      paint.globalCompositeOperation = 'lighter';
      paint.globalAlpha = 0.8 * burn;
      paint.drawImage(fire, slot.x - 600 * scale, burnMiddle - 350 * scale, 1200 * scale, 700 * scale);
      paint.globalCompositeOperation = 'source-over';
    }

    paint.globalAlpha = 1;
    if (isHeld) {
      sheet.draw(paint, points, slot, { lamp, spread, burn });
      lightEdge(paint, points, 0.5 * lamp);
    }
    if (isHeld && burn > 0) {
      const burnHeight = burnFoot - burnTop;
      paint.globalCompositeOperation = 'lighter';
      paint.globalAlpha = 0.2 * burn;
      paint.drawImage(fire, slot.x - paperWidth * 0.74, burnMiddle - burnHeight * 1.55, paperWidth * 1.48, burnHeight * 3.1);
      paint.globalCompositeOperation = 'source-over';
    }

    drawLid(paint, slot, lid, paperWidth, lamp, burn > 0 ? { fire, burn } : null);
    drawMachine(ms, lamp, burn);
  }

  function tear(): TornSlip {
    const { dpr, slot, scale, sheet } = fitted();
    const points = bendSlip({ out: slip.length, full: slip.length, width: slip.width, slotX: slot.x, slotY: slot.y, scale, lean: 0, lift: 0, shake: 0 });
    const y = Math.floor(points.at(-1)!.y);
    const width = Math.ceil(Math.max(...points.map((point) => point.width)));
    const x = slot.x - width / 2;
    const height = Math.floor(slot.y) - y;
    const torn = offscreen(width * dpr, height * dpr);
    const ink = context(torn);
    ink.setTransform(dpr, 0, 0, dpr, -x * dpr, -y * dpr);
    sheet.draw(ink, points, slot, { lamp: LAMP_LOW, spread: 1, burn: 1 });
    return { canvas: torn, x, y, width, height };
  }

  return {
    total: Math.ceil((burnsAt + 1.15) * 1000),
    printedMs: doneMs,
    litMs: Math.ceil((burnsAt + LIGHT_COMES) * 1000),
    restsMs: msAt(slip.restsAt),
    outAt: (ms) => lengthAt(ms) / slip.length,
    whenOut: (share) => msAt(share * slip.length),
    draw,
    tear,
    steady: () => {
      trembles = 0;
    },
    holdSlip: (held) => {
      isHeld = held;
    },
  };
};

/** The slip as it is read out: the picture says it only with ink. */
function spokenSlip(text: SceneText): string {
  return [
    `${text('left')} 1`,
    text('leftWhat'),
    `${text('leftWhy1')} ${text('leftWhy2')}`,
    `${text('unsure')} 1`,
    text('unsureWhat'),
    `${text('changed')} ${ADDED} ${REMOVED}`,
    `${text('writtenBy1')} ${text('writtenBy2')}`,
  ].join('. ');
}

/** The slip's shadow on the wall, lower and to the right of the lamp; its edge is soft because it is drawn in layers. */
function castShadow(paint: CanvasRenderingContext2D, head: SlipPoint, slot: { x: number; y: number }, paperWidth: number, strength: number) {
  const [right, down] = [16, 14];
  paint.globalAlpha = strength;
  paint.fillStyle = '#000';
  for (let layer = 0; layer < 9; layer += 1) {
    const wider = layer * 3.6 - 6;
    paint.beginPath();
    paint.moveTo(slot.x - paperWidth / 2 + right - wider, slot.y);
    paint.lineTo(head.x - head.width / 2 + right - wider, head.y + down - wider);
    paint.lineTo(head.x + head.width / 2 + right + wider, head.y + down - wider);
    paint.lineTo(slot.x + paperWidth / 2 + right + wider, slot.y);
    paint.fill();
  }
}

function lightEdge(paint: CanvasRenderingContext2D, points: readonly SlipPoint[], strength: number) {
  paint.globalAlpha = strength;
  paint.strokeStyle = '#fff';
  paint.lineWidth = 0.8;
  paint.beginPath();
  for (const { x, y, width } of points) paint.lineTo(x - width / 2, y);
  paint.stroke();
}

/** The machine's top: a slot, and what the paper and the light leave on it. */
function drawLid(paint: CanvasRenderingContext2D, slot: { x: number; y: number }, lid: number, paperWidth: number, lamp: number, light: { fire: HTMLCanvasElement; burn: number } | null) {
  const left = slot.x - lid / 2;
  const front = slot.y + SLOT_ABOVE;
  const [bandTop, bandHeight] = [front - 30, 40];
  const clipToLid = () => {
    paint.beginPath();
    paint.moveTo(left + 1, front + 1);
    paint.lineTo(left + lid - 1, front + 1);
    paint.lineTo(left + lid - 19, front - MACHINE_TOP);
    paint.lineTo(left + 19, front - MACHINE_TOP);
    paint.closePath();
    paint.clip();
  };
  const fillBand = (color: string | CanvasGradient, strength: number) => {
    paint.globalAlpha = strength;
    paint.fillStyle = color;
    paint.fillRect(left, bandTop, lid, bandHeight);
  };

  // Before the slot it covers the foot of the paper.
  paint.save();
  clipToLid();
  paint.beginPath();
  paint.rect(left, slot.y - 0.5, lid, bandHeight);
  paint.clip();
  const metal = paint.createLinearGradient(0, front - MACHINE_TOP, 0, front);
  metal.addColorStop(0, '#232320');
  metal.addColorStop(1, '#3a3a35');
  fillBand(metal, 1);
  fillBand('#0a0a09', 1 - lamp);
  paint.globalAlpha = 0.2 * lamp;
  paint.fillStyle = '#efe9da';
  paint.fillRect(slot.x - paperWidth / 2, slot.y, paperWidth, 3);
  if (light) {
    paint.globalCompositeOperation = 'lighter';
    paint.globalAlpha = 0.75 * light.burn;
    paint.drawImage(light.fire, slot.x - 260, slot.y - 34, 520, 68);
  }
  paint.restore();

  // Behind the slot it lies under everything already drawn.
  paint.save();
  paint.globalCompositeOperation = 'destination-over';
  clipToLid();
  fillBand('#1d1d1a', 1);
  paint.restore();

  paint.globalAlpha = 1;
  paint.fillStyle = '#030303';
  paint.fillRect(slot.x - paperWidth / 2 - 9, slot.y - 1.2, 9, 3);
  paint.fillRect(slot.x + paperWidth / 2, slot.y - 1.2, 9, 3);
}
