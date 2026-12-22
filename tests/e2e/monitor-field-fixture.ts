import type { FieldFolder, FieldLeaf, FieldLight, FieldLightsRead, FieldRead } from "../../src/shared/lib/work-status/tauri-work-status-field";

/**
 * A field of any size for Monitor's specs and pictures: invented folders and files, laid out as
 * `src-tauri/src/work_status/field/drawing.rs` does, whose rules are the Build sheet's of
 * `docs/specs/2026-12-22-work-monitor.md`. It stands in for Rust, so nothing here proves the layout.
 */

/** A folder by its own files and the folders in it. */
type Tree = number | { files?: number; in: Record<string, Tree> };

/** A repository of about 13,000 files: a few large folders, some small ones and loose files. */
export const LARGE: Tree = {
  files: 34,
  in: {
    app: { files: 12, in: {
      panels: { in: { canvas: 210, table: 130, chart: 96, rail: 60, editor: { files: 40, in: { marks: 88, blocks: 120, tools: 74 } }, search: 116, tray: 71, notes: 162, menus: 98, frame: 64 } },
      screens: { in: { start: 118, review: 184, harbour: 162, board: 210, library: 230, stock: 146, profile: 90, tour: 104 } },
      core: { in: { store: 320, dates: 64, money: 48, text: 70, queue: 130, checks: 96, files: 110 } },
      parts: { in: { orders: 230, filters: 160, notes: 140, labels: 88 } },
      models: 268, shell: 110, tiny: 14,
    } },
    engine: { files: 9, in: {
      crates: { in: { parser: { files: 30, in: { grammar: 420, tokens: 220 } }, layout: 260, index: 190, wire: 150, clock: 90, paths: 96, codec: 74 } },
      src: { in: { commands: 260, windows: 120, updates: 84, sync: 160 } },
      icons: 52, build: 20,
    } },
    docs: { files: 96, in: { records: { in: { changes: 880, choices: 520, notes: 210 } }, guides: 150, plans: 118, trials: 60, pictures: 46 } },
    tests: { files: 14, in: { replay: { in: { graph: 260, layout: 180, wire: 200, text: 110 } }, screens: 300, rules: 296, samples: 290, tools: 76 } },
    tools: { files: 210, in: { shared: 240, release: 60, perf: 48 } },
    pictures: { in: { brand: { in: { marks: 210, photos: 180, fonts: 70 } } } },
    words: { in: { en: 93, ko: 93, ja: 93, zh: 93 } },
    examples: { in: { shop: 126, library: 126 } },
    public: { files: 20, in: { brand: 48, icons: 47 } },
    hooks: 40, bench: 36, config: 28,
  },
};

/** 300 files: every dot stands apart. */
export const SMALL: Tree = { files: 0, in: { app: { in: { core: 120, panels: 34, screens: 36 } }, words: { in: { en: 90 } } } };

/** 27,000 files, past one file a dot in a small window. */
export const HUGE: Tree = { files: 40, in: { packages: { in: { studio: { in: { a: 2600, b: 1900, c: 1400 } }, tests: { in: { d: 1500, e: 1100 } }, scripts: 900 } }, handbook: { in: { pages: 3200 } }, ...(LARGE as { in: Record<string, Tree> }).in } };

const WORDS = ["admit", "badge", "carry", "drawer", "entry", "filter", "grid", "hold", "input", "join", "keep", "ledger", "merge", "names", "order", "place", "query", "route", "sheet", "trail"];
const ENDS = ["ts", "test.ts", "tsx", "md", "json"];

/** The paths of `tree` depth first, the same on every call. */
export function pathsOf(tree: Tree, prefix = ""): string[] {
  const { files = 0, in: folders = {} } = typeof tree === "number" ? { files: tree } : tree;
  return [
    ...Array.from({ length: files }, (_, index) => `${prefix}${WORDS[index % WORDS.length]}-${WORDS[Math.floor(index / WORDS.length) % WORDS.length]}${index >= 400 ? `-${Math.floor(index / 400)}` : ""}.${ENDS[index % ENDS.length]}`),
    ...Object.entries(folders).flatMap(([name, inside]) => pathsOf(inside, `${prefix}${name}/`)),
  ];
}

interface Folder { name: string; path: string; count: number; files: string[]; inside: Folder[]; kind: FieldFolder["kind"] }
interface Area { x: number; y: number; w: number; h: number }

function folderOf(paths: readonly string[], name = "", path = ""): Folder {
  const files = paths.filter((each) => !each.slice(path.length).includes("/"));
  const groups = new Map<string, string[]>();
  for (const each of paths) {
    const rest = each.slice(path.length);
    if (rest.includes("/")) groups.set(rest.slice(0, rest.indexOf("/")), [...(groups.get(rest.slice(0, rest.indexOf("/"))) ?? []), each]);
  }
  return { name, path: path.replace(/\/$/, ""), count: paths.length, files, inside: [...groups].map(([own, held]) => folderOf(held, own, `${path}${own}/`)), kind: "folder" };
}

const allFiles = (folder: Folder): string[] => [...folder.files, ...folder.inside.flatMap(allFiles)];

/** A squarified treemap: `parts` largest first, each as near a square as its row allows. */
function squarified(parts: readonly Folder[], area: Area): Area[] {
  const free = { ...area };
  let left = parts.reduce((sum, part) => sum + part.count, 0);
  const placed: Area[] = [];
  while (placed.length < parts.length) {
    const rest = parts.slice(placed.length);
    const [long, side] = free.w >= free.h ? [free.w, free.h] : [free.h, free.w];
    let [sum, count, best] = [0, 0, Infinity];
    for (const part of rest) {
      const next = sum + part.count;
      const thick = (next / left) * long;
      const worst = Math.max(...[rest[0]!, part].map((each) => { const length = (each.count / next) * side; return Math.max(thick / length, length / thick); }));
      if (worst > best) break;
      [best, sum, count] = [worst, next, count + 1];
    }
    const thick = (sum / left) * long;
    let offset = 0;
    const stands = free.w >= free.h;
    for (const part of rest.slice(0, count)) {
      const length = (part.count / sum) * side;
      placed.push(stands ? { x: free.x, y: free.y + offset, w: thick, h: length } : { x: free.x + offset, y: free.y, w: length, h: thick });
      offset += length;
    }
    if (stands) { free.x += thick; free.w -= thick; } else { free.y += thick; free.h -= thick; }
    left -= sum;
  }
  return placed;
}

const inset = ({ x, y, w, h }: Area, left: number, top: number, right = left, bottom = right): Area => ({ x: x + left, y: y + top, w: w - left - right, h: h - top - bottom });

export interface LaidOut { read: FieldRead; dotOf: ReadonlyMap<string, number>; namesOf: ReadonlyMap<number, string[]> }

/** `paths` laid out in `width` by `height` px. */
export function layOut(paths: readonly string[], width: number, height: number, generation = 1): LaidOut {
  const total = paths.length;
  const isOfFew = total < 1200;
  const leafUnder = isOfFew ? Math.max(14, total * 0.05) : total * 0.017;
  const plates: (Omit<FieldFolder, "firstDot" | "dots"> & { from: number; to: number })[] = [];
  const grids: { files: string[]; area: Area }[] = [];
  const place = (folder: Folder, area: Area, depth: number) => {
    const least = depth === 0 ? total * 0.011 : isOfFew ? 0 : total * 0.0035;
    const own = folder.inside.filter((each) => each.count >= least);
    const pooled = [...folder.files, ...folder.inside.filter((each) => each.count < least).flatMap(allFiles)];
    const parts = [...own.sort((a, b) => b.count - a.count), ...(pooled.length > 0 ? [{ name: "", path: "", count: pooled.length, files: pooled, inside: [], kind: depth === 0 ? "other" as const : "loose" as const }] : [])].sort((a, b) => b.count - a.count);
    squarified(parts, area).forEach((given, index) => {
      const part = parts[index]!;
      const inner = inset(given, depth === 0 ? 4 : 2, depth === 0 ? 4 : 2);
      const namePx = depth === 0 && given.h > 44 ? 24 : depth === 1 && part.kind === "folder" && given.h > 46 && inner.w > part.name.length * 6 + 8 ? 17 : 0;
      const plate = depth < 2 ? { ...inset(inner, -2, -2), name: namePx > 0 ? part.name : "", path: part.path, kind: part.kind, level: (depth + 1) as 1 | 2, files: part.count, from: grids.length, to: 0 } : null;
      if (plate) plates.push(plate);
      const edge = part.kind !== "folder" ? 2 : depth === 0 ? 3 : 1;
      const content = inset(inner, edge, namePx, edge, edge);
      if (part.kind !== "folder" || part.inside.length === 0 || part.count < leafUnder || depth >= 3) grids.push({ files: allFiles(part), area: inset(content, isOfFew ? 6 : 2, 0, isOfFew ? 6 : 2) });
      else place(part, content, depth + 1);
      if (plate) plate.to = grids.length;
    });
  };
  place(folderOf(paths), { x: 0, y: 0, w: width, h: height }, 0);

  const gridOf = (count: number, { w, h }: Area) => {
    const columns = Math.max(1, Math.min(count, Math.round(Math.sqrt((count * w) / h))));
    return { columns, across: w / columns, down: h / Math.ceil(count / columns) };
  };
  const pitchesAt = (perDot: number) => grids.flatMap(({ files, area }) => { const count = Math.ceil(files.length / perDot); const { across, down } = gridOf(count, area); return Array<number>(count).fill(Math.min(across, down)); }).sort((a, b) => a - b);
  const filesPerDot = ([1, 2, 4, 8] as const).find((perDot) => { const all = pitchesAt(perDot); return all[Math.floor(all.length / 2)]! >= 3; }) ?? 8;

  const dotOf = new Map<string, number>();
  const namesOf = new Map<number, string[]>();
  const leaves: FieldLeaf[] = [];
  const firstDots = [0];
  const steps: number[] = [];
  for (const { files, area } of grids) {
    const count = Math.ceil(files.length / filesPerDot);
    const { columns, across, down } = gridOf(count, area);
    const firstDot = firstDots.at(-1)!;
    for (let dot = 0; dot < count; dot += 1) {
      steps.push(Math.round((area.x + ((dot % columns) + 0.5) * across) * 16), Math.round((area.y + (Math.floor(dot / columns) + 0.5) * down) * 16));
      const names = files.slice(dot * filesPerDot, (dot + 1) * filesPerDot);
      namesOf.set(firstDot + dot, names);
      for (const name of names) dotOf.set(name, firstDot + dot);
    }
    leaves.push({ firstDot, dots: count, pitch: Math.min(across, down) });
    firstDots.push(firstDot + count);
  }
  const folders = plates.map(({ from, to, ...plate }) => ({ ...plate, firstDot: firstDots[from]!, dots: firstDots[to]! - firstDots[from]! }));
  const positions = Buffer.from(Uint16Array.from(steps).buffer).toString("base64");
  return { read: { status: "read", generation, files: total, filesPerDot, folders, leaves, positions, leftOut: [] }, dotOf, namesOf };
}

/** One lit file: who opened it how many seconds ago, and the worktrees it is not committed in. */
export interface Lit { path: string; opened?: [pid: number, agoS: number][]; uncommitted?: [worktreeId: string, agoS: number][] }

export const lightsOf = (laid: LaidOut, lit: readonly Lit[], nowMs: number, serial = 1, more: Partial<FieldLightsRead> = {}): FieldLightsRead => ({
  generation: laid.read.generation, serial, whole: true, gone: [], more: 0, leftOut: [],
  lights: lit.flatMap(({ path, opened = [], uncommitted = [] }): FieldLight[] => {
    const dot = laid.dotOf.get(path);
    return dot === undefined ? [] : [{
      dot, path, isNew: false, isFolder: false,
      hands: opened.map(([pid, agoS]) => ({ pid, subagent: null, readAtMs: nowMs - agoS * 1000, changedAtMs: null })),
      uncommitted: uncommitted.map(([worktreeId, agoS]) => ({ worktreeId, changedAtMs: nowMs - agoS * 1000 })),
    }];
  }),
  ...more,
});

/** What the four sessions of the pictures have lit: runs of files in a few folders each, and seven files in two worktrees. */
export function workOf(paths: readonly string[], who: readonly { pid: number; worktreeId: string }[]): Lit[] {
  const under = (folder: string) => paths.filter((path) => path.startsWith(folder));
  const lit = new Map<string, Lit>();
  const touch = (path: string | undefined, add: (lit: Lit) => void) => {
    if (!path) return;
    const held = lit.get(path) ?? { path, opened: [], uncommitted: [] };
    add(held);
    lit.set(path, held);
  };
  const scatter = (session: number, folder: string, count: number, from: number, isUncommitted: (index: number) => boolean, agoS: (index: number) => number) => {
    const files = under(folder);
    const { pid, worktreeId } = who[session]!;
    for (let index = 0; index < count; index += 1) {
      const path = files[(from + index * 7 + (index % 3) * 11) % files.length];
      touch(path, (held) => { if (!isUncommitted(index)) held.opened!.push([pid, agoS(index)]); else if (held.uncommitted!.length === 0) held.uncommitted!.push([worktreeId, agoS(index)]); });
    }
  };
  const often = (nth: number) => (index: number) => index % nth === 0;
  const since = (least: number, step: number) => (index: number) => least + index * step;
  scatter(0, "app/panels/", 26, 40, often(2), since(130, 24));
  scatter(0, "app/screens/", 30, 300, often(1), since(200, 20));
  scatter(0, "app/core/", 14, 90, often(3), since(240, 30));
  scatter(0, "app/parts/", 12, 30, often(2), since(170, 40));
  scatter(0, "engine/crates/", 8, 200, often(9), since(300, 60));
  scatter(0, "words/", 24, 8, often(1), since(220, 25));
  scatter(1, "app/core/", 24, 200, often(4), since(80, 28));
  scatter(1, "app/screens/", 14, 20, often(5), since(90, 40));
  scatter(1, "words/", 14, 3, often(1), since(180, 35));
  scatter(1, "docs/", 16, 1200, often(2), since(150, 45));
  scatter(1, "tests/screens/", 7, 60, often(3), since(300, 50));
  scatter(2, "app/panels/notes/", 22, 12, () => false, since(75, 30));
  scatter(2, "engine/src/", 9, 90, () => false, since(120, 60));
  scatter(3, "docs/guides/", 7, 20, () => false, since(100, 70));
  scatter(3, "app/core/queue/", 6, 60, () => false, since(140, 60));
  const now = (session: number, path: string | undefined, agoS: number) => touch(path, (held) => held.opened!.unshift([who[session]!.pid, agoS]));
  const canvas = under("app/panels/canvas/");
  [[61, 31], [75, 34], [77, 40], [92, 44], [94, 52]].forEach(([at, agoS]) => now(0, canvas[at!], agoS!));
  const stock = under("app/screens/stock/");
  [[20, 38], [52, 47]].forEach(([at, agoS]) => now(0, stock[at!], agoS!));
  now(1, under("app/core/dates/")[30], 12);
  now(1, under("app/core/money/")[17], 26);
  now(1, under("app/panels/tray/")[33], 41);
  now(2, under("engine/src/sync/")[70], 88);
  now(3, under("app/screens/start/")[44], 94);
  const both = [under("app/screens/review/")[31], ...["en", "ja", "zh"].flatMap((folder) => [under(`words/${folder}/`)[41], under(`words/${folder}/`)[52]])];
  both.forEach((path, index) => touch(path, (held) => { held.uncommitted = [[who[0]!.worktreeId, 380 + index * 9], [who[1]!.worktreeId, 35 + index * 60]]; }));
  return [...lit.values()];
}
