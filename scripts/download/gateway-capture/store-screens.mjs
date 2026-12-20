// The Overview's example: the store of `store-repository.mjs` open in the app, shot as two map
// pictures (before and after the commit that refunds part of an order) and one open concept, with
// that commit's files as data. Nothing is drawn or composed here; what the app does not show fails the run.
import { shownRepository, FAKE_STORE_ROOT } from "./capture-context.mjs";
import { chromeOverMap, dragMap, drawnConcepts, drawnNames, ringedOnPicture, stillMap } from "./map-picture.mjs";
import { commitLines, makeStoreRepository, STORE_COMMIT_FILES, STORE_CONCEPTS, STORE_DAY, STORE_MARKED, STORE_SECOND_FILES } from "./store-repository.mjs";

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

const CONCEPT_PICTURE = { width: 672, height: 378 };
/**
 * Device pixels per CSS pixel of every store picture. The Overview's 75rem column draws them up to
 * about 1.24x their CSS size, so a 2x screen needs 2.48; 2 left them soft. The Overview's contract
 * holds the files to it as `STORE_PICTURE_RATIO` (`tests/contract/brand/gateway-screen-assets.contract.test.ts`).
 */
const PICTURE_RATIO = 2.5;
/**
 * The concept is shot in a window as low as its picture: the app lays the map out in the first, and
 * in the second its panel's own scroll area ends between two rows, in English under the line about
 * the changed code and in Korean, where that line is shorter, one row below.
 */
const CONCEPT_LAYOUT_WINDOW = { width: 1240, height: 760 };
const CONCEPT_WINDOW = { en: { width: 1240, height: 394 }, ko: { width: 1240, height: 404 } };
/** What is kept right of the panel. */
const CONCEPT_MARGIN = 16;
/**
 * How far the wheel turns in, in the CSS pixels the page receives, so the app writes the neighbour's
 * name clear of the concept's own. The browser divides a sent turn by the device scale.
 */
const CONCEPT_WHEEL = { en: 210, ko: 120 };
/** Where the lit concept is dragged to: its name whole left of the panel, and no other mark half behind it. */
const CONCEPT_AT = { en: { x: 711, y: 150 }, ko: { x: 700, y: 181 } };

const nodeId = (slug) => slug.replace("capabilities/", "capability:");
const CAPABILITIES = Object.keys(STORE_CONCEPTS).filter((slug) => slug.startsWith("capabilities/"));

function expect(holds, message) {
  if (!holds) throw new Error(`store: ${message}`);
}
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const inside = (box, clip, margin = 0) =>
  box.left >= clip.x + margin && box.right <= clip.x + clip.width - margin && box.top >= clip.y + margin && box.bottom <= clip.y + clip.height - margin;
const touches = (rect, clip) =>
  rect.x < clip.x + clip.width && rect.x + rect.width > clip.x && rect.y < clip.y + clip.height && rect.y + rect.height > clip.y;

async function openMap(page, url, window) {
  await page.setViewportSize(window);
  await page.goto(url(MAP_ROUTE));
  await page.waitForLoadState("networkidle");
  await page.waitForFunction(() => (window.__atlasMap?.nodes?.() ?? []).length > 0, undefined, { polling: "raf", timeout: 120_000 });
  // The evidence behind the rings is read after the map is drawn.
  await page.waitForTimeout(2000);
  await stillMap(page);
}

/** Selects the concept as a person does and reads what its panel says. */
async function openConcept(page, slug) {
  const node = (await drawnConcepts(page)).find(({ id }) => id === nodeId(slug));
  expect(node, `${slug} is not on the map`);
  await page.mouse.click(node.x, node.y);
  await page.waitForFunction((id) => window.__atlasMap.selection().nodeId === id, nodeId(slug), { polling: "raf" });
  const panel = page.getByTestId("map-detail-panel");
  await panel.waitFor();
  await page.waitForTimeout(800);
  await stillMap(page);
  return {
    title: (await panel.getByRole("heading").first().innerText()).trim(),
    path: await panel.getByTestId("map-detail-panel-code").getAttribute("title"),
    changed: (await panel.getByTestId("map-detail-panel-code-changed").count()) > 0,
  };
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

/** The resting map dragged clear of the toolbar, with what the window then shows. */
async function shootMap(page, url, dragBy) {
  await openMap(page, url, MAP_WINDOW);
  const resting = await mapBox(page);
  const by = dragBy ?? { x: 0, y: MAP_MIDDLE - (resting.top + resting.bottom) / 2 };
  await dragMap(page, { x: MAP_WINDOW.width - 40, y: MAP_WINDOW.height - 110 }, by);
  await page.mouse.move(MAP_WINDOW.width - 2, MAP_WINDOW.height - 2);
  await page.waitForTimeout(800);
  const line = page.getByTestId("topology-recheck-line");
  const shot = await page.screenshot();
  return {
    by,
    shot,
    box: await mapBox(page),
    nodes: await drawnConcepts(page),
    names: await drawnNames(page),
    ringed: await ringedOnPicture(page, shot),
    recheck: (await line.count()) ? Number(await line.getAttribute("data-recheck-total")) : 0,
    chrome: await chromeOverMap(page),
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

/** The two map pictures: the same places, and the amber rings only after the commit. */
async function captureMaps({ repository, commit, open, url, enlarged }) {
  const scale = PICTURE_RATIO * enlarged;
  const page = await open(repository, { scale, day: STORE_DAY });
  const before = await shootMap(page, url);
  expect(before.ringed.length === 0 && before.recheck === 0, `before the commit the app already marks ${before.ringed.join(", ") || before.recheck}`);

  commit();
  const after = await shootMap(page, url, before.by);
  // Only now does the app write under each domain how many of its concepts are old.
  const clip = mapClip(after.box, scale);
  const cut = (state) => cutPicture(page, state.shot, clip, scale);
  const pictures = { "store-map-before": await cut(before), "store-map": await cut(after) };
  expect(same(after.ringed, STORE_MARKED.map(nodeId)), `the map rings ${after.ringed.join(", ") || "nothing"}`);
  expect(after.recheck === STORE_MARKED.length, `the app counts ${after.recheck} concepts to recheck`);
  for (const { id, x, y } of after.nodes) {
    const was = before.nodes.find((node) => node.id === id);
    expect(was && Math.hypot(was.x - x, was.y - y) <= 0.5, `${id} moved between the two pictures`);
  }
  for (const state of [before, after]) {
    expect(state.nodes.length === Object.keys(STORE_CONCEPTS).length, `${state.nodes.length} concepts on the map`);
    const crossed = state.names.filter(({ box }) => !inside(box, clip, 2));
    expect(crossed.length === 0, `the picture's edge is on the name ${crossed.map(({ text }) => text).join(", ")}`);
    const over = state.chrome.filter((rect) => touches(rect, clip));
    expect(over.length === 0, `the app draws ${JSON.stringify(over)} over the map picture`);
  }
  const concepts = new Map();
  for (const slug of CAPABILITIES) {
    await openMap(page, url, CONCEPT_LAYOUT_WINDOW);
    concepts.set(slug, await openConcept(page, slug));
  }
  for (const slug of STORE_MARKED) {
    const { title } = concepts.get(slug);
    expect(after.names.some((name) => name.id === nodeId(slug) && name.text === title), `the map picture lacks the name ${title}`);
  }
  expect(same([...concepts].filter(([, { changed }]) => changed).map(([slug]) => slug), STORE_MARKED), "the panels name other concepts as changed than the map rings");
  await page.context().close();
  return { pictures, concepts };
}

/** The first marked concept open, its panel and its lit name in one window. */
async function captureConcept({ repository, open, url, locale }) {
  const [slug] = STORE_MARKED;
  const window = CONCEPT_WINDOW[locale];
  const page = await open(repository, { scale: PICTURE_RATIO, day: STORE_DAY });
  await openMap(page, url, CONCEPT_LAYOUT_WINDOW);
  await page.setViewportSize(window);
  await page.waitForTimeout(2000);
  const { title } = await openConcept(page, slug);
  const lit = async () => (await drawnConcepts(page)).find(({ id }) => id === nodeId(slug));
  // One turn of the wheel under the concept parts it from its domain.
  let node = await lit();
  await page.mouse.move(node.x + 3, node.y + 30);
  await page.mouse.wheel(0, -CONCEPT_WHEEL[locale] * PICTURE_RATIO);
  await page.waitForTimeout(800);
  await stillMap(page);
  node = await lit();
  const at = CONCEPT_AT[locale];
  await dragMap(page, { x: 150, y: window.height - 120 }, { x: at.x - node.x, y: at.y - node.y });
  await page.evaluate(() => document.activeElement?.blur());
  await page.mouse.move(window.width - 2, window.height - 2);
  await page.waitForTimeout(800);

  const panel = await page.getByTestId("map-detail-panel").boundingBox();
  const right = Math.round(panel.x + panel.width) + CONCEPT_MARGIN;
  const clip = { x: right - CONCEPT_PICTURE.width, y: Math.round(panel.y + (panel.height - CONCEPT_PICTURE.height) / 2), ...CONCEPT_PICTURE };
  expect(panel.y >= clip.y + 8 && panel.y + panel.height <= clip.y + clip.height - 8, `the panel is ${panel.height} pixels tall, too tall for the picture`);
  const map = { ...clip, width: panel.x - clip.x };
  const name = (await drawnNames(page)).find(({ id, text }) => id === nodeId(slug) && text === title);
  expect(name && inside(name.box, map, 8), `the name ${title} is not whole beside its panel: ${JSON.stringify(name?.box)} in ${JSON.stringify(map)}`);
  const over = (await chromeOverMap(page)).filter((rect) => touches(rect, map));
  expect(over.length === 0, `the app draws ${JSON.stringify(over)} beside the panel`);
  const frame = { x: panel.x, y: panel.y, width: panel.width, height: panel.height };
  const half = (await drawnDiscs(page))
    .map((disc) => ({ ...disc, x: disc.left, y: disc.top, width: disc.right - disc.left, height: disc.bottom - disc.top }))
    .filter((disc) => touches(disc, clip) && !inside(disc, map) && !inside(disc, frame));
  expect(half.length === 0, `the panel or the picture's edge cuts the marks ${half.map(({ x, y, width }) => `${Math.round(x - clip.x)},${Math.round(y - clip.y)} (${Math.round(width)} wide)`).join("; ")}`);
  const cut = await page.evaluate(cutLines);
  expect(cut.length === 0, `the panel cuts through ${cut.join(", ")}`);
  const png = await cutPicture(page, await page.screenshot(), clip, PICTURE_RATIO);
  await page.context().close();
  return { "store-concept": png };
}

/** The lines of text the panel's lower edge runs through; runs in the page. */
function cutLines() {
  const body = document.querySelector('[data-testid="map-detail-panel-body"]');
  const edge = body.getBoundingClientRect().bottom;
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const cut = [];
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    const range = document.createRange();
    range.selectNodeContents(text);
    if ([...range.getClientRects()].some((line) => line.width > 1 && line.top < edge && line.bottom > edge)) cut.push(text.data.trim());
  }
  return cut;
}

/** The commit as the Overview lists it; `concept` is the one whose document names that file as its code. */
function commitExample(store, concepts) {
  const lines = commitLines(store.dir);
  expect(same(lines.keys(), STORE_COMMIT_FILES), `the second commit changes ${lines.size} other files than the listed ${STORE_COMMIT_FILES.length}`);
  const owner = new Map([...concepts].map(([slug, { path }]) => [path, slug]));
  for (const [slug, path] of Object.entries(STORE_SECOND_FILES)) owner.set(path, slug);
  return {
    commit: store.subject,
    files: STORE_COMMIT_FILES.map((path) => ({ path, lines: lines.get(path), concept: owner.get(path) ?? null })),
    concepts: STORE_MARKED.map((slug) => ({ slug, title: concepts.get(slug).title })),
  };
}

/**
 * Makes the store for `locale`, shoots it and deletes it. `open` opens a repository in a fresh
 * browser context at a device scale; `url` is a route's address in the locale.
 */
export async function captureStore({ locale, open, url }) {
  const store = makeStoreRepository(locale);
  try {
    const repository = shownRepository(store.dir, FAKE_STORE_ROOT);
    const { pictures, concepts } = await captureMaps({ repository, commit: () => store.commitPartialRefund(), open, url, enlarged: MAP_ENLARGED[locale] });
    const example = commitExample(store, concepts);
    expect(same(new Set(example.files.map(({ concept }) => concept).filter(Boolean)), STORE_MARKED), "the commit's files belong to other concepts than the marked ones");
    return { pictures: { ...pictures, ...(await captureConcept({ repository, open, url, locale })) }, example };
  } finally {
    store.remove();
  }
}
