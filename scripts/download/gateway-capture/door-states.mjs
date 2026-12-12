// The Overview doors' two states. Each door picture is shot twice from the app: after (the picture
// the page shows) and before, the same screen as the folder stood before the change the door names.
// Where the two differ is read from the page's own geometry (DOM rects, and each map's automation
// probe for what its canvas draws), never from the pixels, and planned as the pieces the page moves.

/** Half the box around a code-map concept that holds its stale ring, in CSS pixels. */
const RING_HALF_PX = 18;
/** Air around a drawn line, a ≠ mark or a title, so its anti-aliased edge sits inside its piece. */
const MAP_PAD_PX = 4;
/** The radius of an organization line's ≠ mark (`DIFFERS_MARK_RADIUS_PX`) and its stroke. */
const DIFFERS_MARK_HALF_PX = 10;
/** How far apart two tops may be and still be one place: DOM rects carry fractions. */
const SAME_PLACE_PX = 0.5;
/** How far inside the panel's edge the plate starts, so the panel's 1px border stays the picture's own. */
const PLATE_INSET_PX = 2;

/**
 * What each door measures. `items` are the panel parts compared by their words between the two states;
 * `figures` are marks that appear in the after state only and are set down (`set-down` in
 * `src/shared/motion/set-down.ts`); `insert` how a new row arrives.
 */
export const DOOR_MEASURES = {
  code: {
    panel: '[data-testid="map-detail-panel"]',
    items: [
      '[data-testid="map-detail-panel-definition"]',
      '[data-testid="map-detail-panel-code"]',
      '[data-testid="map-detail-panel-code-changed"]',
      '[data-testid="map-detail-panel-reach-counts"]',
      '[data-testid="map-detail-panel-footer"]',
    ],
    figures: [],
    map: { kind: "code", node: "capability:meaning-write-safety" },
    insert: "unroll",
    figuresAt: "event",
  },
  fde: {
    panel: '[data-testid="organization-map-panel"]',
    items: [
      '[data-testid="organization-map-panel-row"] > dt',
      '[data-testid="organization-map-panel-answer"]',
      '[data-testid="organization-map-sources"] > h3',
      '[data-testid="organization-map-source"]',
    ],
    figures: ['[data-testid="organization-map-panel-row"] > dt svg'],
    map: { kind: "organization", slug: "organization/decisions/refund-threshold" },
    insert: "fade",
    figuresAt: "answer",
  },
};

/** Reads one state of a door in the page: the panel, its parts, the new figures and what the map draws. */
export function measureDoorState(page, measures) {
  return page.evaluate((spec) => {
    const rectOf = (element) => {
      const box = element.getBoundingClientRect();
      return { x: box.left, y: box.top, w: box.width, h: box.height };
    };
    const panel = document.querySelector(spec.panel);
    if (!panel) throw new Error(`no ${spec.panel} on the page`);
    const items = spec.items.flatMap((selector) =>
      [...document.querySelectorAll(selector)].map((element) => ({ selector, key: element.textContent.trim(), rect: rectOf(element) })),
    );
    const figures = spec.figures.flatMap((selector) => [...document.querySelectorAll(selector)].map((element) => ({ selector, rect: rectOf(element) })));
    let map;
    if (spec.map.kind === "code") {
      const node = window.__atlasMap.nodes().find((candidate) => candidate.id === spec.map.node && !candidate.hidden);
      const canvas = document.querySelector('[data-testid="ontology-map-canvas"]').getBoundingClientRect();
      map = { kind: "code", center: { x: canvas.left + node.x, y: canvas.top + node.y } };
    } else {
      const frame = window.__organizationMap.frame();
      const at = (x, y) => ({ x: frame.canvas.left + x, y: frame.canvas.top + y });
      const ends = (row) => row.from === spec.map.slug || row.to === spec.map.slug;
      map = {
        kind: "organization",
        links: frame.links.filter(ends).map((link) => ({ from: link.from, to: link.to, path: link.path.map((value, index) => value + (index % 2 ? frame.canvas.top : frame.canvas.left)) })),
        labels: frame.labels.filter(ends).map((label) => ({ from: label.from, to: label.to, rect: { ...at(label.left, label.top), w: label.right - label.left, h: label.bottom - label.top } })),
        documents: frame.documents.map((document) => ({ slug: document.slug, center: at(document.x, document.y), reach: document.diameterPx / 2 + document.reachPx })),
        titles: frame.titles.map((title) => ({ slug: title.slug, rect: { ...at(title.left, title.top), w: title.right - title.left, h: title.bottom - title.top } })),
      };
    }
    return { panel: rectOf(panel), items, figures, map };
  }, measures);
}

const shift = (rect, crop) => ({ x: rect.x - crop.x, y: rect.y - crop.y, w: rect.w, h: rect.h });
const pad = (rect, by) => ({ x: rect.x - by, y: rect.y - by, w: rect.w + 2 * by, h: rect.h + 2 * by });
const square = (center, half) => ({ x: center.x - half, y: center.y - half, w: 2 * half, h: 2 * half });

/** The smallest rect holding every rect given. */
function union(rects) {
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.w));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.h));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

function pathBox(path) {
  const xs = path.filter((_, index) => index % 2 === 0);
  const ys = path.filter((_, index) => index % 2 === 1);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

/** A drawn line's middle, where the map sets its ≠ mark (`curvePoint(…, 0.5)`). */
export function pathMiddle(path) {
  const middle = Math.floor(path.length / 4) * 2;
  return { x: path[middle], y: path[middle + 1] };
}

/**
 * Matches the panel parts of the two states by selector and words: a part in both that moved is an
 * anchor (how far everything under it moved), a part only after is an insert, and a part whose words
 * changed in place is a swap. O(n²) in the panel's parts, a few dozen.
 */
export function matchPanelParts(before, after) {
  const unmatchedBefore = [...before];
  const anchors = [];
  const added = [];
  for (const part of after) {
    const index = unmatchedBefore.findIndex((candidate) => candidate.selector === part.selector && candidate.key === part.key);
    if (index === -1) {
      added.push(part);
      continue;
    }
    const [was] = unmatchedBefore.splice(index, 1);
    anchors.push({ before: was.rect, after: part.rect });
  }
  const swaps = [];
  const inserts = [];
  for (const part of added) {
    const index = unmatchedBefore.findIndex((candidate) => candidate.selector === part.selector);
    if (index === -1) {
      inserts.push(part.rect);
      continue;
    }
    const [was] = unmatchedBefore.splice(index, 1);
    swaps.push({ before: was.rect, after: part.rect });
  }
  if (unmatchedBefore.length) throw new Error(`a panel part left the picture, which the doors do not play: ${unmatchedBefore.map((part) => part.key).join(", ")}`);
  return { anchors, swaps, inserts: inserts.sort((a, b) => a.y - b.y) };
}

/** How far the panel's content under `y` (after state) has moved down. */
function movedAt(anchors, y) {
  const below = anchors.filter((anchor) => anchor.after.y >= y - SAME_PLACE_PX).sort((a, b) => a.after.y - b.after.y);
  return below.length ? below[0].after.y - below[0].before.y : null;
}

/**
 * The pieces one door plays, every rect in CSS pixels of the crop. A piece reads `from` one state's
 * picture at `src` and stands at `at` in the after picture; `move` is how far above `at` it starts.
 * Kinds: `band` slides the panel's content down by `move`; `insert` is a new row; `swap` a part whose
 * words changed, both states riding their band; `cover` holds the before state over a figure until it
 * is set down; `figure` is set down; `wipe` uncovers a new line from its first end; `fade` leaves.
 * `clip` is the crop in the page's CSS pixels, as the shot took it.
 */
export function planDoorPieces({ door, before, after, clip, mapChanges = { added: [], differs: [] } }) {
  const measures = DOOR_MEASURES[door];
  const crop = { x: clip.x, y: clip.y, w: clip.width, h: clip.height };
  const pieces = [];
  const panel = shift(after.panel, crop);
  const bottom = crop.h;
  const { anchors, swaps, inserts } = matchPanelParts(before.items, after.items);
  let movedAbove = 0;
  const cuts = [];
  inserts.forEach((rect, index) => {
    const moved = movedAt(anchors, rect.y + rect.h);
    if (moved === null || moved <= movedAbove) throw new Error(`nothing under the new row at ${Math.round(rect.y)} moved down to make room`);
    const room = moved - movedAbove;
    const top = rect.y - crop.y;
    pieces.push({ kind: "insert", from: "after", src: { x: panel.x, y: top, w: panel.w, h: room }, at: { x: panel.x, y: top, w: panel.w, h: room }, move: 0, order: index });
    cuts.push({ top, moved });
    movedAbove = moved;
  });
  cuts.forEach((cut, index) => {
    const end = index + 1 < cuts.length ? cuts[index + 1].top - cut.moved : bottom;
    const start = cut.top - (index === 0 ? 0 : cuts[index - 1].moved);
    const height = Math.min(end, bottom) - start;
    if (height > 0) pieces.push({ kind: "band", from: "before", src: { x: panel.x, y: start, w: panel.w, h: height }, at: { x: panel.x, y: start + cut.moved, w: panel.w, h: height }, move: cut.moved });
  });
  for (const swap of swaps) {
    const moved = swap.after.y - swap.before.y;
    const was = shift(swap.before, crop);
    const now = shift(swap.after, crop);
    pieces.push({ kind: "swap", from: "before", src: was, at: { ...was, y: was.y + moved }, move: moved, leaves: true });
    pieces.push({ kind: "swap", from: "after", src: now, at: now, move: moved, leaves: false });
  }
  const plate = cuts.length
    ? { x: panel.x + PLATE_INSET_PX, y: cuts[0].top, w: panel.w - 2 * PLATE_INSET_PX, h: bottom - cuts[0].top }
    : null;
  for (const figure of after.figures) {
    const at = shift(figure.rect, crop);
    pieces.push({ kind: "cover", from: "plate", src: at, at, move: 0 });
    pieces.push({ kind: "figure", from: "after", src: at, at, move: 0, scale: "mark" });
  }

  if (after.map.kind === "code") {
    const ring = shift(square(after.map.center, RING_HALF_PX), crop);
    pieces.push({ kind: "cover", from: "before", src: ring, at: ring, move: 0 });
    pieces.push({ kind: "figure", from: "after", src: ring, at: ring, move: 0, scale: "ring" });
  } else {
    const linkIn = (state, change) => state.map.links.find((link) => link.from === change.from && link.to === change.to);
    const labelIn = (state, change) => state.map.labels.filter((label) => label.from === change.from && label.to === change.to).map((label) => label.rect);
    for (const change of mapChanges.added) {
      const link = linkIn(after, change);
      if (!link) throw new Error(`the after map draws no line ${change.from} → ${change.to}`);
      const end = after.map.documents.find((document) => document.slug === change.to);
      const title = after.map.titles.filter((candidate) => candidate.slug === change.to).map((candidate) => candidate.rect);
      const box = shift(pad(union([pathBox(link.path), ...labelIn(after, change), square(end.center, end.reach), ...title]), MAP_PAD_PX), crop);
      const first = { x: link.path[0], y: link.path[1] };
      const last = { x: link.path.at(-2), y: link.path.at(-1) };
      pieces.push({ kind: "wipe", from: "before", src: box, at: box, move: 0, toward: last.y < first.y ? "up" : "down" });
    }
    for (const change of mapChanges.differs) {
      const was = linkIn(before, change);
      const link = linkIn(after, change);
      if (was && link) {
        const box = shift(pad(union([pathBox(was.path), pathBox(link.path), ...labelIn(before, change), ...labelIn(after, change)]), MAP_PAD_PX), crop);
        pieces.push({ kind: "fade", from: "before", src: box, at: box, move: 0 });
      }
      const mark = shift(square(pathMiddle(link.path), DIFFERS_MARK_HALF_PX), crop);
      pieces.push({ kind: "cover", from: "before", src: mark, at: mark, move: 0 });
      pieces.push({ kind: "figure", from: "after", src: mark, at: mark, move: 0, scale: "mark" });
    }
  }
  return { pieces: pieces.map((piece) => ({ ...piece, src: round(piece.src), at: round(piece.at) })), plate: plate && round(plate), insert: measures.insert, figuresAt: measures.figuresAt };
}

const round = (rect) => ({ x: Math.round(rect.x * 2) / 2, y: Math.round(rect.y * 2) / 2, w: Math.round(rect.w * 2) / 2, h: Math.round(rect.h * 2) / 2 });

/** The map lines a door's change adds, and those whose accounts it makes differ, from the bridge's two answers. */
export function organizationMapChanges(beforeLinks, afterLinks, slug) {
  const key = (link) => `${link.from}>${link.to}>${link.says}`;
  const was = new Map(beforeLinks.filter((link) => link.from === slug).map((link) => [key(link), link]));
  const added = [];
  const differs = [];
  for (const link of afterLinks.filter((candidate) => candidate.from === slug)) {
    const old = was.get(key(link));
    if (!old) added.push({ from: link.from, to: link.to });
    if (link.differs && !old?.differs) differs.push({ from: link.from, to: link.to });
  }
  return { added, differs };
}
