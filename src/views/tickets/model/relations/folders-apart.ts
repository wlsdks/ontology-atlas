import { groupedBy } from '@/shared/lib/grouped-by';

/** The characters the narrowest row keeps of a folder: in the list beside two figures of five digits, in Korean. */
export const LEAST_ROOM = 16;

const CUT = '…';
/** What is left of a name once `…` stands for the rest. */
const KEPT = LEAST_ROOM - CUT.length;

/** From the last folder to the first, so that the same place in two paths has the same number. */
const foldersOf = (path: string) => path.split('/').filter(Boolean).reverse();

/**
 * Short names for those of `paths` that a row would cut to the same end: the folders that differ, then the last one,
 * as `…/card/…/server/`. The rest keep their whole name, of which a row keeps the end.
 */
export function foldersApart(paths: Iterable<string>): ReadonlyMap<string, string> {
  const cut = [...new Set(paths)].filter((path) => path.length > LEAST_ROOM);
  const names = new Map<string, string>();
  const taken = new Set<string>();
  const isFree = (name: string) => !taken.has(name.slice(0, KEPT));
  for (const alike of groupedBy(cut, (path) => path.slice(-KEPT)).values()) {
    if (alike.length === 1) continue;
    const all = alike.map(foldersOf);
    alike.forEach((path, at) => {
      const folders = all[at]!;
      const first = nameBy(marksOf(folders, all.filter((other) => other !== folders)), folders, all);
      // The same folder at another depth reads the same: then another of its folders names it.
      const name = isFree(first) ? first : (otherNames(folders, all).find(isFree) ?? first);
      names.set(path, name);
      taken.add(name.slice(0, KEPT));
    });
  }
  return names;
}

/** By each folder alone, then by each two. */
function otherNames(folders: string[], all: string[][]): string[] {
  const each = folders.map((_, at) => at);
  return [...each.map((at) => [at]), ...each.flatMap((at) => each.slice(at + 1).map((next) => [at, next]))].map((marks) => nameBy(marks, folders, all));
}

function nameBy(marked: number[], folders: string[], all: string[][]): string {
  const marks = marked.toSorted((one, other) => other - one);
  const most = Math.max(2, Math.floor((KEPT - 2 - 3 * (marks.length - 1)) / marks.length));
  let before = folders.length;
  let name = '';
  for (const mark of marks) {
    name += `${before > mark + 1 ? `${CUT}/` : ''}${snipped(folders[mark]!, all.map((each) => each[mark] ?? ''), most)}/`;
    before = mark;
  }
  if (before > 1) name += `${CUT}/`;
  return before > 0 ? `${name}${folders[0]}/` : name;
}

/** The fewest folders by which one path is known from all the others; of equals the one nearest to the end. */
function marksOf(folders: string[], others: string[][]): number[] {
  const marks: number[] = [];
  let left = others;
  while (left.length > 0) {
    const same = folders.map((folder, at) => left.filter((other) => other[at] === folder));
    const best = same.reduce((found, now, at) => (now.length < same[found]!.length ? at : found), 0);
    if (same[best]!.length === left.length) {
      // The others are longer and end like this one, which is known by where it begins.
      if (!marks.includes(folders.length - 1)) marks.push(folders.length - 1);
      break;
    }
    marks.push(best);
    left = same[best]!;
  }
  return marks;
}

/** At most `most` characters of a folder's name, cut at the one place at which the names beside it stay apart. */
function snipped(folder: string, beside: string[], most: number): string {
  if (folder.length <= most) return folder;
  const names = [...new Set(beside)];
  const longest = Math.max(...names.map((name) => name.length));
  const cuts = [
    (name: string) => `${CUT}${name.slice(-(most - 1))}`,
    (name: string) => `${name.slice(0, most - 1)}${CUT}`,
    ...Array.from({ length: Math.max(0, longest - most) }, (_, from) => (name: string) => `${CUT}${name.slice(from + 1, from + most - 1)}${CUT}`),
  ].map((cut) => (name: string) => (name.length <= most ? name : cut(name)));
  const apart = (cut: (name: string) => string) => new Set(names.map(cut)).size;
  let best = cuts[0]!;
  for (const cut of cuts) {
    if (apart(best) === names.length) break;
    if (apart(cut) > apart(best)) best = cut;
  }
  return best(folder);
}
