import type { OutlineFolder } from '@/shared/lib/open-vault/tree-facts-protocol';

/**
 * Where the folders of a project stand around its name, before the Map has a concept to draw. At
 * most the twelve folders of an outline, so it is worked out in place; every name has a row of its
 * own on its side, so no two can meet, and one project always draws the same picture.
 */

export interface StarFolder {
  /** Below the project's root; '' for the project itself. */
  path: string;
  label: string;
  /** The mark it hangs from; null for the project. */
  parent: string | null;
  x: number;
  y: number;
  /** Where its name stands beside the dot. */
  side: 'left' | 'right' | 'above' | 'corner';
  /** 0..1 beside the fullest folder; the project and a folder that only holds others are 1. */
  weight: number;
}

export interface StarSize {
  width: number;
  height: number;
}

/** What a name beside the outermost dot may take. */
const NAME_ROOM_PX = 118;
/** How far apart the rows of one side stand when there is height to spare. */
const ROW_PX = 46;
/** The fullest folder's own place left of the project, with its folders all round it. */
const HUB_X = -132;
const HUB_REACH_X = 88;
/** The rows a folder of that round may not take on the project's side: the project's name and line are there. */
const PROJECT_BAND_PX = 62;
const SIDE_REACH_X = 124;
/** How far toward its folders any other folder that holds some stands. */
const INNER_HUB = 0.46;
/** The ends of a side lean in by this share of its reach, so a side reads as part of a round; less beside the project, whose name stands above it. */
const END_LEAN = { hub: 0.5, project: 0.12 };
/** A dot stands up to this share nearer than its place, so the picture is no wheel. */
const LOOSENESS = 0.16;
const ROW_DRIFT = 0.14;

const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));

function hashOf(text: string): number {
  let hash = 2166136261;
  for (const letter of text) hash = Math.imul(hash ^ (letter.codePointAt(0) ?? 0), 16777619) >>> 0;
  return hash;
}

/** 0..1, always the same for one name. */
const chanceOf = (text: string) => (hashOf(text) % 1000) / 1000;

interface Branch {
  /** The folder the others share, or null for a folder that hangs from the project. */
  hub: string | null;
  leaves: OutlineFolder[];
}

function branchesOf(folders: readonly OutlineFolder[]): Branch[] {
  const shared = new Map<string, OutlineFolder[]>();
  for (const folder of folders) {
    const parent = parentOf(folder.path);
    if (parent) shared.set(parent, [...(shared.get(parent) ?? []), folder]);
  }
  const hubs = new Set([...shared].filter(([, inside]) => inside.length > 1).map(([parent]) => parent));
  const branches: Branch[] = [...hubs].map((hub) => ({ hub, leaves: shared.get(hub)! }));
  for (const folder of folders) {
    // A folder that holds others and files of its own is drawn once, as the one that holds them.
    if (!hubs.has(parentOf(folder.path)) && !hubs.has(folder.path)) branches.push({ hub: null, leaves: [folder] });
  }
  return branches.sort((a, b) => b.leaves.length - a.leaves.length);
}

interface Place { x: number; y: number }

/** `rows` places on one side of a centre, top to bottom, leaning in at both ends. */
function side(rows: number, reachX: number, height: number, endLean: number): Place[] {
  const step = Math.min(ROW_PX, height / Math.max(rows, 1));
  const half = Math.max((step * (rows - 1)) / 2, 1);
  return Array.from({ length: rows }, (_, index) => {
    const y = (index - (rows - 1) / 2) * step;
    const lean = rows < 3 ? 0 : (y / half) ** 2;
    return { x: reachX * (1 - endLean * lean), y };
  });
}

/** Round the fullest folder: most on the far side, the rest above and below the line to the project. */
function roundTheHub(count: number, height: number): Place[] {
  const near = count < 4 ? 0 : Math.floor(count * 0.4);
  const far = side(count - near, -HUB_REACH_X, height, END_LEAN.hub);
  const top = Math.ceil(near / 2);
  const step = Math.min(ROW_PX * 0.8, (height / 2 - PROJECT_BAND_PX) / Math.max(top - 1, 1));
  const nearSide = Array.from({ length: near }, (_, index) => {
    const above = index < top;
    const outward = above ? top - 1 - index : index - top;
    const y = PROJECT_BAND_PX + outward * step;
    return { x: HUB_REACH_X * (0.62 - outward * 0.3), y: above ? -y : y };
  });
  // Clockwise from the lowest on the far side, so the fullest folders are not all in one place.
  return [...far.reverse(), ...nearSide];
}

/** The project first, then each folder after the one it hangs from; the whole is centred in the box. */
export function placeFolderStar(name: string, folders: readonly OutlineFolder[], { width, height }: StarSize): StarFolder[] {
  const fullest = Math.max(...folders.map((folder) => folder.files), 1);
  const branches = branchesOf(folders);
  const main = branches[0]?.hub == null ? null : branches.shift()!;
  const placed: StarFolder[] = [{ path: '', label: name, parent: null, x: 0, y: 0, side: 'above', weight: 1 }];

  const put = (branch: Branch, centre: Place, places: readonly Place[], hubAt: (own: readonly Place[]) => Place) => {
    const own = places.map((place, index) => {
      const { path } = branch.leaves[index]!;
      const near = 1 - LOOSENESS * chanceOf(path);
      return { x: centre.x + place.x * near, y: centre.y + place.y + ROW_PX * ROW_DRIFT * (chanceOf(`${path}/`) * 2 - 1) };
    });
    if (branch.hub !== null) {
      placed.push({ path: branch.hub, label: `${branch.hub}/`, parent: '', ...hubAt(own), side: 'corner', weight: 1 });
    }
    own.forEach(({ x, y }, index) => {
      const { path, files } = branch.leaves[index]!;
      placed.push({
        path,
        label: `${branch.hub === null ? path : path.slice(branch.hub.length + 1)}/`,
        parent: branch.hub ?? '',
        x,
        y,
        side: x < centre.x ? 'left' : 'right',
        weight: Math.sqrt(files / fullest),
      });
    });
  };

  if (main) put(main, { x: HUB_X, y: 0 }, roundTheHub(main.leaves.length, height), () => ({ x: HUB_X, y: 0 }));
  // With no folder that holds the most, both sides of the project take a share.
  const count = branches.reduce((sum, branch) => sum + branch.leaves.length, 0);
  const onLeft = main ? 0 : Math.floor(count / 2);
  const places = [...side(count - onLeft, SIDE_REACH_X, height, END_LEAN.project), ...side(onLeft, -SIDE_REACH_X, height, END_LEAN.project).reverse()];
  let next = 0;
  for (const branch of branches) {
    const own = places.slice(next, next += branch.leaves.length);
    put(branch, { x: 0, y: 0 }, own, (stood) => ({
      x: (stood.reduce((sum, { x }) => sum + x, 0) / stood.length) * INNER_HUB,
      y: (stood.reduce((sum, { y }) => sum + y, 0) / stood.length) * INNER_HUB,
    }));
  }

  const left = Math.min(...placed.map(({ x }) => x));
  const right = Math.max(...placed.map(({ x }) => x));
  const top = Math.min(...placed.map(({ y }) => y));
  const bottom = Math.max(...placed.map(({ y }) => y));
  const fit = Math.min(1, (width - NAME_ROOM_PX * 2) / Math.max(right - left, 1));
  return placed.map((folder) => ({ ...folder, x: (folder.x - (left + right) / 2) * fit, y: folder.y - (top + bottom) / 2 }));
}

/** How tall a picture of these folders wants to be: a few stand close to the words, not in an empty box. */
export function starHeight(folders: readonly OutlineFolder[]): number {
  const branches = branchesOf(folders);
  const all = branches.reduce((sum, { leaves }) => sum + leaves.length, 0);
  const main = branches[0]?.hub == null ? 0 : branches[0].leaves.length;
  const rows = main === 0 ? Math.ceil(all / 2) : Math.max(main < 4 ? main : Math.ceil(main * 0.6), all - main, main < 4 ? 0 : 5);
  return rows * ROW_PX;
}

/** The drawn folder a file stands in, the nearest one above it; null when it stands in none. */
export function folderHolding(file: string, star: readonly StarFolder[]): string | null {
  let found: string | null = null;
  for (const { path } of star) {
    if (path && (file === path || file.startsWith(`${path}/`)) && path.length > (found?.length ?? 0)) found = path;
  }
  return found;
}
