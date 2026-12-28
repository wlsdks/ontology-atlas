import { afterRest } from '@/shared/lib/scheduling/delays';
import { between, easeInOut, smooth } from '../../../../lib/scene/easing';
import type { MountScene } from '../../../../lib/scene/scene';
import { element, paintedCanvas } from '../../../opening/scenes/element';
import { context, NO_BOX } from '../../../opening/scenes/light';
import { project } from '../map/camera';
import { pixelBudget } from '../map/pixels';
import { readShop } from '../map/places';
import shared from '../shared/shared.module.css';
import { drawGrid, drawLight, drawMarks, drawWire, makeFloorGlows, markRadius, type Floor } from './floor';
import { curve, isCut, layoutOf, type Page, type Path, type Shape } from './layout';
import styles from './start.module.css';
import { FILES, tasksOf, type Saved, type TaskId } from './tasks';
import { savedLines, terminal } from './terminal';
import { LIST_SAVED, lightsAt, OVERLAPS, PAYER_SAVED, REFUND_SAVED, RUNS, STOCK_SAVED, TOTAL, TOTAL_SAVED, type PartLight } from './timeline';

const TASKS = ['phone', 'stock', 'free', 'refund'] as const satisfies readonly TaskId[];
/** The parts a task touched, and what stands beside each one's mark. */
const TOUCHED = { order: { file: FILES.list, saved: LIST_SAVED }, inventory: { file: FILES.stock, saved: STOCK_SAVED }, support: { file: FILES.refund, saved: REFUND_SAVED } } as const;
/** The light on the floor is soft, so a quarter of the pixels draws it. */
const LIGHT_SHARE = 0.25;
/** How long the last frame stands before it is drawn once more with every pixel. */
const SHARPENS_AFTER_MS = 160;
/** A mark nearer than this to a word, or to a line, is left out. */
const CLEAR_OF_WORDS = 10;
const CLEAR_OF_LINES = 16;

interface Wire {
  readonly path: Path;
  /** When it sets off and how long it runs, in seconds. */
  readonly from: number;
  readonly lasts: number;
  readonly part: keyof typeof TOUCHED | 'payment';
  /** A line that is lilac from its first instant: it comes to a part another task had reached. */
  readonly isSecond?: true;
}

type Rect = readonly [left: number, top: number, right: number, bottom: number];

const sampled = (path: Path) => Array.from({ length: 24 }, (_, step) => path(step / 24));
const fileName = ({ path }: Saved) => path.slice(path.lastIndexOf('/') + 1);

/**
 * Four agents at work around the shop's map. Each file one saves sends a line to the part of the map it
 * belongs to; two of them meet at Payments, one stops to ask, and one ends with what it left out.
 */
export const mount: MountScene = (stage, { text, textBottom }) => {
  const shop = readShop();
  const payment = shop.find('payment');
  const written = tasksOf(text);
  const terminals = Object.fromEntries(TASKS.map((id) => [id, terminal(id, written[id], text)])) as Record<TaskId, ReturnType<typeof terminal>>;

  const label = (id: string, file?: Saved) => {
    const code = file ? element('code', undefined, fileName(file), ...savedLines(file)) : null;
    return { id, root: element('p', `${styles.label} ${file ? '' : styles.untouched}`, element('b', undefined, text(`place-${id}`)), ...(code ? [code] : [])), code };
  };
  const labels = [...Object.entries(TOUCHED).map(([id, { file }]) => label(id, file)), label('fulfillment')];
  const plate = (id: 'free' | 'phone', file: Saved) => element('p', styles.plate, element('span', undefined, text(id)), element('code', undefined, fileName(file), ...savedLines(file)));
  const plates = { free: plate('free', FILES.total), phone: plate('phone', FILES.payer) };
  const partName = element('p', `${styles.meeting} ${styles.partName}`, text('place-payment'));
  const meeting = element('p', styles.meeting, text('both'));
  const mapName = element('p', styles.mapName, element('b', undefined, text('map')), text('mapOf'));
  const [grid, light, marks] = [paintedCanvas(styles.canvas), paintedCanvas(styles.canvas), paintedCanvas(styles.canvas)];
  const root = element(
    'div',
    `${shared.root} ${styles.root}`,
    grid,
    light,
    marks,
    ...labels.map((one) => one.root),
    plates.free,
    plates.phone,
    partName,
    meeting,
    ...TASKS.map((id) => terminals[id].root),
    mapName,
  );
  stage.append(root);
  stage.setAttribute('role', 'img');
  stage.setAttribute('aria-label', text('alt'));

  const paint = { grid: context(grid), light: context(light), marks: context(marks) };
  const glows = makeFloorGlows();
  const budget = pixelBudget();
  const claim = stage.closest('section')?.querySelector('h1');

  let laidFor = '';
  let floor: Floor | null = null;
  let wires: readonly Wire[] = [];
  let box = NO_BOX;
  let gridBox = NO_BOX;
  let painted = '';
  let sharp = false;
  let time = 0;
  let cancelSharpen = () => {};

  function pageNow(): Page {
    const width = root.offsetWidth;
    // On a page narrower than the picture's least width the picture is drawn smaller.
    const drawn = width / Math.max(1, stage.offsetWidth);
    const claimBottom = claim ? claim.getBoundingClientRect().bottom - stage.getBoundingClientRect().top : 0;
    const shape = (getComputedStyle(root).getPropertyValue('--shape').trim() || 'wide') as Shape;
    const caption = stage.nextElementSibling?.getBoundingClientRect();
    const foot = caption ? stage.getBoundingClientRect().bottom - caption.top : 0;
    return { shape, width, height: root.offsetHeight, claim: claimBottom * drawn, words: textBottom() * drawn, foot: foot * drawn };
  }

  function lay(page: Page) {
    const spanOf = (id: TaskId) => ({ x: terminals[id].root.offsetLeft, width: terminals[id].root.offsetWidth });
    const layout = layoutOf(page, { free: spanOf('free'), phone: spanOf('phone'), stock: spanOf('stock'), refund: spanOf('refund') }, shop);
    root.classList.toggle(styles.short!, layout.isShort);
    for (const id of TASKS) {
      const { y, height } = layout.boxes[id];
      const letters = id === 'free' || id === 'refund' ? layout.front : layout.back;
      const { style } = terminals[id].root;
      style.top = `${y}px`;
      style.height = `${height}px`;
      style.setProperty('--letters', `${letters.size}px`);
      style.setProperty('--row', `${letters.row}px`);
      terminals[id].measure(letters.row);
    }

    const at = shop.places.map(({ x, y }) => project(layout.camera, x, y));
    // Only named parts are drawn: the touched ones, and one more where it stands whole.
    const named = [payment.id, ...Object.keys(TOUCHED), ...(isCut(shop.find('fulfillment'), layout, page) ? [] : ['fulfillment'])];
    const cut = new Set(shop.domains.filter((domain) => !named.includes(domain.id)).map(({ index }) => index));
    const taken: Rect[] = [];
    const put = (one: HTMLElement, x: number, y: number) => {
      const [left, top] = [Math.round(x), Math.round(y)];
      one.style.transform = `translate(${left}px,${top}px)`;
      const [width, height] = [one.offsetWidth, one.offsetHeight];
      if (width) taken.push([left - CLEAR_OF_WORDS, top - CLEAR_OF_WORDS, left + width + CLEAR_OF_WORDS, top + height + CLEAR_OF_WORDS]);
      return { x: left, y: top, width, height };
    };

    const pay = at[payment.index]!;
    const ring = markRadius(pay, layout.marks) * 1.76;
    const { boxes } = layout;
    const ends = { order: at[shop.find('order').index]!, inventory: at[shop.find('inventory').index]!, support: at[shop.find('support').index]! };
    const [free, phone, stock, refund] = [boxes.free, boxes.phone, boxes.stock, boxes.refund];
    /** A point on a terminal's lower edge. */
    const below = ({ x, y, width, height }: typeof free, share: number) => ({ x: x + width * share, y: y + height });
    const supportPath =
      page.shape === 'wide'
        ? curve(below(refund, 0.07), ends.support, 'down', 0.6)
        : page.shape === 'flat'
          ? curve({ x: refund.x, y: refund.y + refund.height * 0.55 }, ends.support, 'across')
          : curve({ x: refund.x + refund.width * 0.12, y: refund.y }, ends.support);
    const toSupport = sampled(supportPath);

    for (const { id, root: one } of labels) {
      const place = shop.find(id);
      const point = at[place.index]!;
      const radius = markRadius(point, layout.marks);
      one.style.display = cut.has(place.index) ? 'none' : '';
      const isUnder = id === 'inventory' || id === 'fulfillment' || (id === 'support' && page.shape === 'flat');
      one.classList.toggle(styles.under!, isUnder);
      // Between two pairs of terminals a name may not reach under the ones on the right.
      const most = page.shape === 'flat' ? layout.boxes.stock.x - CLEAR_OF_WORDS - one.offsetWidth : Infinity;
      // The line from the terminal under it arrives from below, so there the name stands higher.
      const rises = id === 'support' && page.shape === 'tall' ? one.offsetHeight / 2 - 8 : 0;
      const underneath = { x: Math.min(most, point.x - one.offsetWidth / 2), y: point.y + radius + 5 };
      const isCrossed = id === 'inventory' && toSupport.some(({ x, y }) => x > underneath.x - 4 && x < underneath.x + one.offsetWidth + 4 && y > underneath.y && y < underneath.y + one.offsetHeight);
      if (isCrossed) put(one, point.x - radius - 10 - one.offsetWidth, point.y - one.offsetHeight / 2);
      else if (isUnder) put(one, underneath.x, underneath.y);
      else put(one, Math.min(most, point.x + radius + 10), point.y - one.offsetHeight / 2 - rises);
    }

    const two = (part: Wire['part'], from: number, [first, second]: readonly [Path, Path], isSecond?: true): Wire[] => [
      { path: first, from, lasts: 0.3, part, isSecond },
      { path: second, from: from + 0.3, lasts: 0.2, part, isSecond },
    ];

    if (page.shape === 'wide') {
      const apart = ring + 34 * layout.camera.scale / 1.27;
      const [left, right] = [plates.free, plates.phone];
      const one = put(left, pay.x - apart - left.offsetWidth, pay.y - left.offsetHeight / 2);
      const other = put(right, pay.x + apart, pay.y - right.offsetHeight / 2);
      put(meeting, pay.x - meeting.offsetWidth / 2, pay.y + ring + 8);
      put(partName, pay.x - partName.offsetWidth / 2, pay.y + ring + 8);
      const down = { x: one.x + one.width / 2, y: free.y + free.height };
      wires = [
        { path: curve(below(stock, 0.6), ends.inventory), from: STOCK_SAVED, lasts: RUNS, part: 'inventory' },
        { path: curve(below(phone, 0.24), ends.order), from: LIST_SAVED, lasts: RUNS, part: 'order' },
        { path: supportPath, from: REFUND_SAVED, lasts: RUNS, part: 'support' },
        ...two('payment', TOTAL_SAVED, [curve(down, { x: down.x, y: one.y }), curve({ x: one.x + one.width, y: pay.y }, { x: pay.x - ring, y: pay.y }, 'across')]),
        ...two('payment', PAYER_SAVED, [curve(below(phone, 0.9), { x: other.x + other.width / 2, y: other.y }), curve({ x: other.x, y: pay.y }, { x: pay.x + ring, y: pay.y }, 'across')], true),
      ];
    } else if (page.shape === 'flat') {
      put(meeting, pay.x - ring, pay.y + ring + 6);
      put(partName, pay.x - ring, pay.y + ring + 6);
      const right = ({ x, y, width, height }: typeof free, share: number) => ({ x: x + width, y: y + height * share });
      const left = ({ x, y, height }: typeof free, share: number) => ({ x, y: y + height * share });
      wires = [
        { path: curve(left(stock, 0.7), ends.inventory, 'across'), from: STOCK_SAVED, lasts: RUNS, part: 'inventory' },
        { path: curve(right(phone, 0.5), ends.order, 'across'), from: LIST_SAVED, lasts: RUNS, part: 'order' },
        { path: supportPath, from: REFUND_SAVED, lasts: RUNS, part: 'support' },
        { path: curve(right(free, 0.3), { x: pay.x - ring, y: pay.y }, 'across'), from: TOTAL_SAVED, lasts: RUNS, part: 'payment' },
        { path: curve(right(phone, 0.85), { x: pay.x, y: pay.y - ring }, 'across'), from: PAYER_SAVED, lasts: RUNS, part: 'payment', isSecond: true },
      ];
    } else {
      put(meeting, pay.x + ring + 8, pay.y - meeting.offsetHeight / 2);
      put(partName, pay.x + ring + 8, pay.y - partName.offsetHeight / 2);
      const inside = (one: HTMLElement) => Math.max(free.x, pay.x - one.offsetWidth / 2 + 22);
      const over = put(plates.phone, inside(plates.phone), phone.y + phone.height + 16);
      const under = put(plates.free, inside(plates.free), free.y - plates.free.offsetHeight - 16);
      const down = (from: number, to: number) => curve({ x: pay.x, y: from }, { x: pay.x, y: to });
      wires = [
        { path: curve(below(stock, 0.5), ends.inventory), from: STOCK_SAVED, lasts: RUNS, part: 'inventory' },
        { path: curve(below(phone, 0.62), ends.order), from: LIST_SAVED, lasts: RUNS, part: 'order' },
        { path: supportPath, from: REFUND_SAVED, lasts: RUNS, part: 'support' },
        ...two('payment', TOTAL_SAVED, [down(free.y, under.y + under.height), down(under.y, pay.y + ring)]),
        ...two('payment', PAYER_SAVED, [down(phone.y + phone.height, over.y), down(over.y + over.height, pay.y - ring)], true),
      ];
    }

    const trail = wires.filter(({ part }) => part !== 'payment').flatMap(({ path }) => sampled(path));
    const isCovered = (place: (typeof shop.places)[number]) => {
      if (place.kind === 'domain') return cut.has(place.index);
      const point = at[place.index];
      if (!point || point.y < page.words) return true;
      return taken.some(([left, top, right, bottom]) => point.x > left && point.x < right && point.y > top && point.y < bottom) || trail.some(({ x, y }) => Math.hypot(point.x - x, point.y - y) < CLEAR_OF_LINES * point.k);
    };
    floor = { shop, layout, at, hidden: shop.places.map(isCovered) };
  }

  /** Paints the floor, and nothing at all while the last picture of it still holds. */
  function paintFloor(t: number, { width, height }: Page) {
    if (!floor) return;
    const reaches = wires.map(({ from, lasts }) => easeInOut(between(t, from, from + lasts)));
    const lights = lightsAt(t);
    box = budget.fit(marks, root, box, sharp);
    const picture = [laidFor, box.dpr, ...reaches.map((reach) => reach.toFixed(3)), ...Object.values(lights).map(({ share, turned }) => `${share.toFixed(3)} ${turned.toFixed(3)}`)].join();
    if (picture === painted) return;
    painted = picture;

    paint.light.setTransform(1, 0, 0, 1, 0, 0);
    const [lightWidth, lightHeight] = [Math.round(width * LIGHT_SHARE), Math.round(height * LIGHT_SHARE)];
    if (light.width !== lightWidth || light.height !== lightHeight) [light.width, light.height] = [lightWidth, lightHeight];
    paint.light.clearRect(0, 0, lightWidth, lightHeight);
    paint.light.scale(LIGHT_SHARE, LIGHT_SHARE);
    drawLight(paint.light, glows, floor, lights);

    paint.marks.setTransform(box.dpr, 0, 0, box.dpr, 0, 0);
    paint.marks.clearRect(0, 0, width, height);
    drawMarks(paint.marks, floor, lights);
    wires.forEach(({ path, part, isSecond }, index) => {
      const { hue, turned }: PartLight = lights[part]!;
      const isPayment = part === 'payment';
      drawWire(paint.marks, glows, path, reaches[index]!, isPayment || part === 'support' ? hue : 'white', isSecond ? 1 : turned, isPayment ? 0.95 : 0.85);
    });
  }

  function draw(ms: number) {
    const t = ms / 1000;
    const page = pageNow();
    const now = Object.values(page).join(' ');
    if (now !== laidFor) {
      laidFor = now;
      lay(page);
      gridBox = budget.fit(grid, root, NO_BOX, true);
      paint.grid.setTransform(gridBox.dpr, 0, 0, gridBox.dpr, 0, 0);
      paint.grid.clearRect(0, 0, page.width, page.height);
      if (floor) drawGrid(paint.grid, floor, page.width, page.height);
    }
    for (const id of TASKS) terminals[id].draw(t);
    paintFloor(t, page);

    for (const { id, code } of labels) if (code) code.style.opacity = smooth(between(t, TOUCHED[id as keyof typeof TOUCHED].saved + 0.35, TOUCHED[id as keyof typeof TOUCHED].saved + 0.6)).toFixed(2);
    for (const [id, saved] of [['free', TOTAL_SAVED], ['phone', PAYER_SAVED]] as const) {
      plates[id].style.opacity = smooth(between(t, saved + 0.2, saved + 0.4)).toFixed(2);
      plates[id].classList.toggle(styles.overlapping!, t >= OVERLAPS + 0.2);
    }
    const met = t > OVERLAPS;
    partName.style.visibility = met ? 'hidden' : '';
    meeting.style.visibility = met ? '' : 'hidden';
  }

  return {
    total: TOTAL * 1000,
    ignoresPointer: true,
    draw(ms) {
      cancelSharpen();
      sharp = ms >= TOTAL * 1000 && time >= TOTAL * 1000;
      budget.played(ms - time);
      time = ms;
      draw(ms);
      if (sharp || ms < TOTAL * 1000) return;
      cancelSharpen = afterRest(() => {
        sharp = true;
        draw(time);
      }, SHARPENS_AFTER_MS);
    },
    destroy() {
      cancelSharpen();
      for (const canvas of [grid, light, marks]) [canvas.width, canvas.height] = [1, 1];
    },
  };
};
