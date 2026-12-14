// What a capture reads off the app's Flat map: where its marks are, which of them the picture rings,
// what the app draws over the map, and when the camera rests. Every map opens with `?e2e=1`.

/** The concepts on screen and drawn at more than half their ink, in window pixels. */
export function drawnConcepts(page) {
  return page.evaluate(() => {
    const box = document.querySelector('[data-testid="ontology-map-canvas"]').getBoundingClientRect();
    return (window.__atlasMap?.nodes?.() ?? [])
      .filter((node) => !node.hidden && (node.alpha ?? 1) > 0.5)
      .map((node) => ({ id: node.id, x: box.left + node.x, y: box.top + node.y }))
      .filter((node) => node.x >= 0 && node.x <= window.innerWidth && node.y >= 0 && node.y <= window.innerHeight);
  });
}

/** Every name the last frame drew, in window pixels: `id` the concept it names, `box` its place. */
export function drawnNames(page) {
  return page.evaluate(() => {
    const box = document.querySelector('[data-testid="ontology-map-canvas"]').getBoundingClientRect();
    return window.__atlasMap.labels().map((label) => ({
      id: label.nodeId,
      text: label.text,
      box: { left: box.left + label.minX, right: box.left + label.maxX, top: box.top + label.minY, bottom: box.top + label.maxY },
    }));
  });
}

/**
 * The ids of the concepts a window picture draws an amber ring round, read from its pixels, so it is
 * what the map drew: each warm amber pixel near a concept counts for the nearest one, and a concept
 * is ringed when its pixels surround it on at least three sides. O(pixels × concepts on screen).
 */
export async function ringedOnPicture(page, shot) {
  const drawn = await drawnConcepts(page);
  return page.evaluate(
    async ({ data, nodes }) => {
      // The app's content policy refuses a data: fetch, so the bytes are decoded here.
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d");
      context.drawImage(bitmap, 0, 0);
      const { width, height } = canvas;
      const pixels = context.getImageData(0, 0, width, height).data;
      const scale = width / window.innerWidth;
      const reach = 14 * scale;
      const sides = nodes.map(() => new Set());
      const counts = nodes.map(() => 0);
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const at = (y * width + x) * 4;
          const red = pixels[at];
          const green = pixels[at + 1];
          const blue = pixels[at + 2];
          if (!(red > 150 && green > 100 && blue < 120 && red - blue > 70 && red >= green)) continue;
          let best = -1;
          let bestDistance = reach;
          for (let index = 0; index < nodes.length; index += 1) {
            const distance = Math.hypot(nodes[index].x * scale - x, nodes[index].y * scale - y);
            if (distance < bestDistance) {
              bestDistance = distance;
              best = index;
            }
          }
          if (best < 0) continue;
          counts[best] += 1;
          const node = nodes[best];
          sides[best].add(`${Math.sign(Math.round(x - node.x * scale))}${Math.sign(Math.round(y - node.y * scale))}`);
        }
      }
      return nodes.filter((_, index) => counts[index] >= 12 && sides[index].size >= 4).map((node) => node.id);
    },
    { data: shot.toString("base64"), nodes: drawn },
  );
}

/** The surfaces the app draws over the map (toolbar, legend, panel) and the window left of it, outermost only. */
export function chromeOverMap(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('[data-testid="ontology-map-canvas"]');
    const map = canvas.getBoundingClientRect();
    const rects = map.left > 0 ? [{ x: 0, y: 0, width: map.left, height: window.innerHeight }] : [];
    for (const element of document.body.querySelectorAll("*")) {
      if (element === canvas || element.contains(canvas)) continue;
      const style = getComputedStyle(element);
      const alpha = (color) => (color.startsWith("rgba") ? Number(color.slice(color.lastIndexOf(",") + 1, -1)) : color.startsWith("rgb") ? 1 : 0);
      const surface = alpha(style.backgroundColor) > 0.2 || (parseFloat(style.borderTopWidth) > 0 && alpha(style.borderTopColor) > 0.05);
      if (!surface || style.visibility === "hidden" || shownOpacity(element) < 0.05) continue;
      const rect = element.getBoundingClientRect();
      const inside = rect.left >= map.left - 1 && rect.right <= map.right + 1 && rect.top >= map.top - 1 && rect.bottom <= map.bottom + 1;
      if (!inside || rect.width < 8 || rect.height < 8 || rect.width * rect.height > (map.width * map.height) / 6) continue;
      if (clippedAway(element, rect)) continue;
      rects.push({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
    }
    // A closed drawer keeps its parts laid out but cut away by an ancestor that clips.
    function clippedAway(element, rect) {
      for (let node = element.parentElement; node instanceof Element; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.overflowX === "visible" && style.overflowY === "visible" && style.clipPath === "none") continue;
        const clip = node.getBoundingClientRect();
        const width = Math.min(rect.right, clip.right) - Math.max(rect.left, clip.left);
        const height = Math.min(rect.bottom, clip.bottom) - Math.max(rect.top, clip.top);
        if (width <= 1 || height <= 1 || style.clipPath !== "none") return true;
      }
      return false;
    }
    function shownOpacity(element) {
      let opacity = 1;
      for (let node = element; node instanceof Element; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
      return opacity;
    }
    const within = (inner, outer) =>
      inner !== outer && inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
    return rects
      .filter((rect) => !rects.some((other) => within(rect, other)))
      .map((rect) => ({ x: Math.floor(rect.x), y: Math.floor(rect.y), width: Math.ceil(rect.width), height: Math.ceil(rect.height) }));
  });
}

/** Waits until the map's camera has not moved for a run of frames. */
export async function stillMap(page) {
  await page.waitForFunction(
    () => {
      const camera = window.__atlasMap?.camera?.();
      if (!camera) return false;
      const key = [camera.x, camera.y, camera.scale].map((value) => value.toFixed(2)).join();
      const state = (window.__captureStill ??= { key: null, run: 0 });
      state.run = key === state.key ? state.run + 1 : 0;
      state.key = key;
      return state.run >= 30;
    },
    undefined,
    { polling: "raf", timeout: 60_000 },
  );
}

/** Drags empty map from `from` by `by`, as a hand does, and waits for it to rest. */
export async function dragMap(page, from, by) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 12 });
  // A drag that ends at rest leaves no flick behind it.
  await page.waitForTimeout(150);
  await page.mouse.up();
  await stillMap(page);
}
