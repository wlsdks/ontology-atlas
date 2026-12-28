import { between, easeInOut, easeOut, mix, smooth } from '../../../../lib/scene/easing';
import type { MountScene, ScenePointer } from '../../../../lib/scene/scene';
import { element, paintedCanvas } from '../element';
import { context, fit, layGrain, NO_BOX, RADIAN } from '../light';
import { drawBeam, drawBlade, drawBurningRim, drawPool } from './break-light';
import styles from './compass.module.css';
import { DIAGONAL, INNER, TO_BREAK, TURN } from './dial';
import { compassLabels } from './labels';
import { DARK_METAL, drawPlate, drawRing, LIT_METAL } from './metal';
import { needleAngle, passedAngle, pullOf } from './needle';
import { openDoor, paintBreak } from './paint-break';
import { needlePath, paintNeedle } from './paint-needle';
import { clipToPassed, paintGlints, paintScale, type Turning } from './paint-ring';

const TOTAL_MS = 5200;
/** When light comes in through the break, in seconds: only once the needle lies still in it. */
const LIGHT_AT = 4.12;

/**
 * The product's mark at work. The needle is pushed once and swings home; only when it lies still in
 * the break does light come in through that break, along the needle, across the dial.
 */
export const mount: MountScene = (stage, { text, textBottom }) => {
  const ground = element('div', styles.ground);
  const canvas = paintedCanvas(styles.canvas);
  const labels = compassLabels(text);
  stage.append(ground, canvas, labels.box);
  layGrain(canvas);
  const paint = context(canvas);

  /** Everything that depends on the stage's size, made again only when that changes. */
  function lay({ width, height, dpr }: typeof box) {
    const top = textBottom() + 26;
    const room = height - 56 - top;
    const radius = Math.min(room / 2 - 8, 236, width * 0.27);
    const place = { x: width / 2, y: top + room / 2, radius, width };
    ground.style.setProperty('--compass-glow', `${radius * 2.5}px`);
    ground.style.setProperty('--compass-x', `${place.x}px`);
    ground.style.setProperty('--compass-y', `${place.y - radius * 0.1}px`);
    labels.lay(place);
    const beam = drawBeam(radius, dpr);
    return {
      place,
      plate: drawPlate(radius, dpr),
      dark: drawRing(DARK_METAL, radius, dpr),
      lit: drawRing(LIT_METAL, radius, dpr),
      burningRim: drawBurningRim(radius, dpr),
      beam,
      blade: drawBlade(beam, radius, dpr),
      pool: drawPool(radius, dpr),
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
    const { place, plate, dark, lit, burningRim, beam, blade, pool } = laid;
    const { x, y, radius } = place;
    const t = ms / 1000;
    const burn = easeOut(between(t, LIGHT_AT, LIGHT_AT + 0.75));
    const open = easeInOut(between(t, LIGHT_AT, LIGHT_AT + 0.5));
    const turning: Turning = {
      t,
      angle: needleAngle(t) + pullOf(pointer, place, radius),
      passed: passedAngle(t),
      hush: smooth(between(t, 3.35, 4.05)),
    };
    const { angle, passed, hush } = turning;
    const put = (picture: HTMLCanvasElement, right = 0, down = 0) =>
      paint.drawImage(picture, right - picture.width / dpr / 2, down - picture.height / dpr / 2, picture.width / dpr, picture.height / dpr);

    ground.style.opacity = (1 - 0.35 * hush).toFixed(3);
    paint.setTransform(dpr, 0, 0, dpr, 0, 0);
    paint.globalAlpha = 1;
    paint.globalCompositeOperation = 'source-over';
    paint.clearRect(0, 0, width, height);

    paint.save();
    paint.translate(x, y);
    if (burn > 0) {
      paint.globalCompositeOperation = 'lighter';
      paint.globalAlpha = 0.8 * burn;
      put(pool, radius * 1.12 * DIAGONAL, -radius * 1.12 * DIAGONAL);
      paint.globalCompositeOperation = 'source-over';
      paint.globalAlpha = 1;
    }
    put(plate);
    paintScale(paint, radius, turning);
    if (burn > 0) {
      // The light lies on the dial before the needle stands in it.
      withinDial(paint, radius, () => {
        openDoor(paint, open);
        paint.rotate(-TO_BREAK);
        paint.globalCompositeOperation = 'lighter';
        paint.globalAlpha = burn;
        put(blade);
      });
    }
    castRoomShadow(paint, radius, angle, burn);
    if (burn > 0) withinDial(paint, radius, () => castBreakShadow(paint, radius, angle, burn));
    paint.globalAlpha = 1;
    put(dark);
    if (passed > 0.2) {
      paint.save();
      clipToPassed(paint, radius, passed);
      paint.globalAlpha = mix(1, 0.5, hush);
      put(lit);
      paint.restore();
    }
    paintGlints(paint, radius, turning, burn);
    if (burn > 0) {
      paint.globalCompositeOperation = 'lighter';
      paint.globalAlpha = burn;
      put(burningRim);
      paint.globalCompositeOperation = 'source-over';
      paintBreak(paint, radius, beam, beam.width / dpr, burn, open);
    }
    paint.globalAlpha = 1;
    paintNeedle(paint, radius, angle, burn, hush);
    paint.restore();

    labels.nameFiles(paint, place, passed);
    labels.nameBreaks(place, easeOut(between(t, LIGHT_AT + 0.3, LIGHT_AT + 0.8)), easeOut(between(t, LIGHT_AT + 0.6, LIGHT_AT + 1)));
  }

  // Its needle is heavy and swings, so it answers a hand with the weight of one.
  return { total: TOTAL_MS, draw, spring: { stiffness: 46, dampingRatio: 3.6 / (2 * Math.sqrt(46)) } };
};

function withinDial(paint: CanvasRenderingContext2D, radius: number, draw: () => void) {
  paint.save();
  paint.beginPath();
  paint.arc(0, 0, radius * INNER, 0, TURN);
  paint.clip();
  draw();
  paint.restore();
}

/** The needle's shadow under the room's lamp. Both shadows are soft because they are drawn in layers. */
function castRoomShadow(paint: CanvasRenderingContext2D, radius: number, angle: number, burn: number) {
  paint.save();
  paint.translate(radius * 0.035, radius * 0.075);
  paint.rotate(angle * RADIAN);
  paint.fillStyle = '#000';
  paint.globalAlpha = 0.11 * (1 - 0.5 * burn);
  for (let layer = 0; layer < 7; layer += 1) {
    const grown = 1 + (layer - 3) * 0.03;
    needlePath(paint, radius, grown * (1 + 0.02 * layer), grown);
    paint.fill();
  }
  paint.restore();
}

/** The long shadow the light in the break throws, away from the break. */
function castBreakShadow(paint: CanvasRenderingContext2D, radius: number, angle: number, burn: number) {
  paint.fillStyle = '#0a0705';
  paint.globalAlpha = 0.2 * burn;
  for (let layer = 0; layer < 10; layer += 1) {
    const share = layer / 9;
    const away = radius * (0.06 + 0.2 * share) * DIAGONAL;
    paint.save();
    paint.translate(-away, away);
    paint.rotate(angle * RADIAN);
    needlePath(paint, radius, 0.98 + 0.1 * share, 0.97 + 0.05 * share);
    paint.fill();
    paint.restore();
  }
}
