// The Overview's map: the store of `store-repository.mjs` open in the app with Payments selected, the part
// two of its tasks changed. The app marks it; nothing is drawn or composed here. A name the picture's edge
// would cut, or a surface of the app over it, fails the run.
import { shownRepository, FAKE_STORE_ROOT } from "./capture-context.mjs";
import { chromeOverMap, dragMap, drawnConcepts, drawnNames, stillMap } from "./map-picture.mjs";
import { makeStoreRepository, STORE_DAY } from "./store-repository.mjs";

/** The Flat map with the concept list folded. */
const MAP_ROUTE = "/topology/?e2e=1&index=collapsed";
/** The window the map is shot in: low, so the app lays the store out as wide as the wide picture. */
const MAP_WINDOW = { width: 1240, height: 440 };
/**
 * Each picture's part of the window in CSS pixels, and how far apart it may hold Payments and Orders.
 * The app writes its smallest names at 11px whatever the zoom, so a picture may be at most 1.047 times as
 * wide as the narrowest place the page draws it in, or a name falls under 10.5px (`MAP_SIZES` in
 * `src/views/download/model/work-pieces.ts` holds the same sizes).
 */
const MAP_PICTURES = {
  "store-map": { width: 538, height: 202, apart: { en: 340, ko: 340 } },
  "store-map-narrow": { width: 282, height: 190, apart: { en: 196, ko: 205 } },
};
const SELECTED = "domain:payment";
const USED_BY = "domain:order";
const FRAMED = [SELECTED, USED_BY, "capability:refund"];
/** The radius kept clear round a part's mark: the selected one's ring is the widest. */
const MARK = 28;
/** Where the drag puts the picture's middle: between the toolbar and the legend, left of the selection's panel. */
const PICTURE_MIDDLE = { x: 560, y: 222 };

/** Device pixels per CSS pixel of the picture, as every other piece of the Overview has. */
const PICTURE_RATIO = 4;
function expect(holds, message) {
  if (!holds) throw new Error(`store: ${message}`);
}
const inside = (box, clip, margin = 0) =>
  box.left >= clip.x + margin && box.right <= clip.x + clip.width - margin && box.top >= clip.y + margin && box.bottom <= clip.y + clip.height - margin;
const touches = (rect, clip) =>
  rect.x < clip.x + clip.width && rect.x + rect.width > clip.x && rect.y < clip.y + clip.height && rect.y + rect.height > clip.y;

async function openMap(page, url, window) {
  await page.setViewportSize(window);
  await page.goto(url(MAP_ROUTE));
  await page.waitForLoadState("networkidle");
  await page.waitForFunction(() => (window.__atlasMap?.nodes?.() ?? []).length > 0, undefined, { polling: "raf", timeout: 120_000 });
  // Marks for changed code are read after the map is drawn.
  await page.waitForTimeout(2000);
  await stillMap(page);
}

/** Selects Payments by a press on its mark, as a person does. */
async function selectPayments(page) {
  const mark = (await drawnConcepts(page)).find(({ id }) => id === SELECTED);
  expect(mark, "Payments is not on the map");
  await page.mouse.click(mark.x, mark.y);
  await page.waitForTimeout(1200);
  await stillMap(page);
}

/** Payments' and Orders' marks in window pixels, wherever they stand. */
function twoParts(page) {
  return page.evaluate(
    (ids) => {
      const box = document.querySelector('[data-testid="ontology-map-canvas"]').getBoundingClientRect();
      const nodes = window.__atlasMap.nodes();
      return ids.map((id) => nodes.find((node) => node.id === id)).map(({ x, y }) => ({ x: box.left + x, y: box.top + y }));
    },
    [SELECTED, USED_BY],
  );
}

/** Turns the wheel until the two parts stand at most `apart` from each other: selecting one brings it close. */
async function zoomOut(page, apart) {
  for (let turn = 0; turn < 30; turn += 1) {
    const [payments, orders] = await twoParts(page);
    if (orders.x - payments.x <= apart) return;
    await page.mouse.move(PICTURE_MIDDLE.x, PICTURE_MIDDLE.y);
    await page.mouse.wheel(0, 60);
    await page.waitForTimeout(300);
    await stillMap(page);
  }
  expect(false, "the map does not zoom out far enough");
}

/** The box of what the picture is about: the two parts, the selected one's feature, and their names. */
async function partsBox(page) {
  const names = (await drawnNames(page)).filter(({ id }) => FRAMED.includes(id)).map(({ box }) => box);
  const marks = (await twoParts(page)).map(({ x, y }) => ({ left: x - MARK, right: x + MARK, top: y - MARK, bottom: y + MARK }));
  const boxes = [...names, ...marks];
  return {
    left: Math.min(...boxes.map(({ left }) => left)),
    right: Math.max(...boxes.map(({ right }) => right)),
    top: Math.min(...boxes.map(({ top }) => top)),
    bottom: Math.max(...boxes.map(({ bottom }) => bottom)),
  };
}

/** The picture `name` of the open map, framed on Payments and Orders. */
async function shootParts(page, name, locale) {
  const { width, height, apart } = MAP_PICTURES[name];
  await zoomOut(page, apart[locale]);
  const before = await partsBox(page);
  // Pressed on empty map, over the parts, where a drag cannot take hold of a mark.
  await dragMap(page, { x: 700, y: 90 }, { x: PICTURE_MIDDLE.x - (before.left + before.right) / 2, y: PICTURE_MIDDLE.y - (before.top + before.bottom) / 2 });
  await page.mouse.move(MAP_WINDOW.width - 2, MAP_WINDOW.height - 2);
  await page.waitForTimeout(800);

  const box = await partsBox(page);
  const clip = { x: Math.round((box.left + box.right - width) / 2), y: Math.round((box.top + box.bottom - height) / 2), width, height };
  const names = (await drawnNames(page)).filter(({ box: { left, right, top, bottom } }) => touches({ x: left, y: top, width: right - left, height: bottom - top }, clip));
  for (const id of [SELECTED, USED_BY]) expect(names.some((each) => each.id === id), `${name} does not name ${id}`);
  const crossed = names.filter(({ box: each }) => !inside(each, clip, 2));
  expect(crossed.length === 0, `the edge of ${name} is on the name ${crossed.map(({ text }) => text).join(", ")}`);
  const over = (await chromeOverMap(page)).filter((rect) => touches(rect, clip));
  expect(over.length === 0, `the app draws ${JSON.stringify(over)} over ${name}`);
  return page.screenshot({ clip });
}

/**
 * Makes the store for `locale`, shoots its map with Payments selected as PNGs by picture name and deletes it.
 * `open` opens a repository in a fresh browser context at a device scale; `url` is a route's address in the locale.
 */
export async function captureStoreMap({ locale, open, url }) {
  const store = makeStoreRepository(locale);
  try {
    const page = await open(shownRepository(store.dir, FAKE_STORE_ROOT), { scale: PICTURE_RATIO, day: STORE_DAY });
    await openMap(page, url, MAP_WINDOW);
    expect((await page.getByTestId("topology-recheck-line").count()) === 0, "the app marks concepts whose code changed");
    await selectPayments(page);
    const pictures = {};
    for (const name of Object.keys(MAP_PICTURES)) pictures[name] = await shootParts(page, name, locale);
    await page.context().close();
    return pictures;
  } finally {
    store.remove();
  }
}
