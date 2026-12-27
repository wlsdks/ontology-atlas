// The Overview's map: the store of `store-repository.mjs` open in the app, resting. Nothing is drawn
// or composed here; a name the picture's edge would cut, or a mark the app would draw on it, fails the run.
import { shownRepository, FAKE_STORE_ROOT } from "./capture-context.mjs";
import { chromeOverMap, dragMap, drawnConcepts, drawnNames, stillMap } from "./map-picture.mjs";
import { makeStoreRepository, STORE_CONCEPTS, STORE_DAY } from "./store-repository.mjs";

/** The Flat map with the concept list folded. */
const MAP_ROUTE = "/topology/?e2e=1&index=collapsed";
/** The map picture's place on the page, in CSS pixels; the file holds it at `PICTURE_RATIO`. */
const MAP_PICTURE = { width: 698, height: 262 };
/**
 * The window the map is shot in: shorter than the desktop app's smallest, so the app lays the store
 * out as wide and low as the picture.
 */
const MAP_WINDOW = { width: 1240, height: 440 };
/**
 * How much larger than 1:1 the map picture shows the app: the most at which every name still fits.
 * The app writes a resting capability name at 11.5px whatever the zoom, so this is what makes it 12px.
 */
const MAP_ENLARGED = { en: 1.05, ko: 1.12 };
/** Where the drag puts the map's middle: between the toolbar and the legend, near which the app writes no name. */
const MAP_MIDDLE = 198;

/** Device pixels per CSS pixel of the picture: enough for the widest the Overview draws it on a 2x screen. */
const PICTURE_RATIO = 2.5;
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

/** Every mark's disc in window pixels, however faint. */
function drawnDiscs(page) {
  return page.evaluate(() => {
    const box = document.querySelector('[data-testid="ontology-map-canvas"]').getBoundingClientRect();
    return window.__atlasMap.dial().discs.map((disc) => ({
      left: box.left + disc.x - disc.r,
      right: box.left + disc.x + disc.r,
      top: box.top + disc.y - disc.r,
      bottom: box.top + disc.y + disc.r,
    }));
  });
}

/** Every mark and name of the resting map, as one box in window pixels. */
async function mapBox(page) {
  const all = [...(await drawnNames(page)).map(({ box }) => box), ...(await drawnDiscs(page))];
  return {
    left: Math.min(...all.map(({ left }) => left)),
    right: Math.max(...all.map(({ right }) => right)),
    top: Math.min(...all.map(({ top }) => top)),
    bottom: Math.max(...all.map(({ bottom }) => bottom)),
  };
}

/** `MAP_PICTURE` round the map's middle, on whole device pixels. */
function mapClip(box, scale) {
  const size = { width: (MAP_PICTURE.width * PICTURE_RATIO) / scale, height: (MAP_PICTURE.height * PICTURE_RATIO) / scale };
  const snap = (value) => Math.round(value * scale) / scale;
  return { x: snap((box.left + box.right - size.width) / 2), y: snap((box.top + box.bottom - size.height) / 2), ...size };
}

/**
 * `clip` of the window picture `shot`, cut on device pixels: the browser's own clip rounds to whole CSS pixels,
 * which an enlarged picture is not made of.
 */
async function cutPicture(page, shot, clip, scale) {
  const data = await page.evaluate(
    async ({ png, x, y, width, height }) => {
      const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      if (x < 0 || y < 0 || x + width > bitmap.width || y + height > bitmap.height) return null;
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext("2d").drawImage(bitmap, -x, -y);
      const cut = new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
      let text = "";
      for (const byte of cut) text += String.fromCharCode(byte);
      return btoa(text);
    },
    { png: shot.toString("base64"), ...Object.fromEntries(["x", "y", "width", "height"].map((key) => [key, Math.round(clip[key] * scale)])) },
  );
  expect(data, "the picture leaves the window");
  return Buffer.from(data, "base64");
}

/**
 * Makes the store for `locale`, shoots its resting map as a PNG and deletes it. `open` opens a
 * repository in a fresh browser context at a device scale; `url` is a route's address in the locale.
 */
export async function captureStoreMap({ locale, open, url }) {
  const store = makeStoreRepository(locale);
  try {
    const scale = PICTURE_RATIO * MAP_ENLARGED[locale];
    const page = await open(shownRepository(store.dir, FAKE_STORE_ROOT), { scale, day: STORE_DAY });
    await openMap(page, url, MAP_WINDOW);
    const resting = await mapBox(page);
    await dragMap(page, { x: MAP_WINDOW.width - 40, y: MAP_WINDOW.height - 110 }, { x: 0, y: MAP_MIDDLE - (resting.top + resting.bottom) / 2 });
    await page.mouse.move(MAP_WINDOW.width - 2, MAP_WINDOW.height - 2);
    await page.waitForTimeout(800);

    const clip = mapClip(await mapBox(page), scale);
    const concepts = await drawnConcepts(page);
    expect(concepts.length === Object.keys(STORE_CONCEPTS).length, `${concepts.length} concepts on the map`);
    const crossed = (await drawnNames(page)).filter(({ box }) => !inside(box, clip, 2));
    expect(crossed.length === 0, `the picture's edge is on the name ${crossed.map(({ text }) => text).join(", ")}`);
    expect((await page.getByTestId("topology-recheck-line").count()) === 0, "the app marks concepts whose code changed");
    const over = (await chromeOverMap(page)).filter((rect) => touches(rect, clip));
    expect(over.length === 0, `the app draws ${JSON.stringify(over)} over the map picture`);
    const picture = await cutPicture(page, await page.screenshot(), clip, scale);
    await page.context().close();
    return picture;
  } finally {
    store.remove();
  }
}
