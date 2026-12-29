import type { CleanPair, ConflictPair, HarnessConflictsRead, UntriedPair } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';
import type { AgentTool } from '@/shared/lib/work-status/tauri-work-status';

export type ReadAnswer = Extract<HarnessConflictsRead, { state: 'read' }>;

/** Where a branch's line ends: at another branch, at the base branch's clash, nowhere known, or at the base branch. */
export type Standing = 'clash' | 'baseClash' | 'untried' | 'arrives';

export interface BranchRow {
  branch: string;
  path: string | null;
  agent: AgentTool | null;
  standing: Standing;
  baseClash: ConflictPair | null;
  /** Why nobody can say that the branch arrives; one with a clash can have such a pair too. */
  untried: UntriedPair | null;
}

export interface RestRow {
  standing: 'untried' | 'arrives';
  /** Branches behind this row while it is closed. */
  hidden: number;
  isOpen: boolean;
}

export type MapRow = BranchRow | RestRow;

export const isBranch = (row: MapRow): row is BranchRow => 'branch' in row;
export const rowKey = (row: MapRow) => (isBranch(row) ? row.branch : `\n${row.standing}`);

/** Past this many quiet branches of one standing, four stay and one row opens the rest. */
const FOLDED_PAST = 5;
const SHOWN_OF_FOLDED = 4;

const STANDINGS: readonly Standing[] = ['clash', 'baseClash', 'untried', 'arrives'];

type Link = readonly [string, string];

/** Every branch of `links`, each beside a partner as far as one column can: a chain is walked from its end. */
export function besidePartners(links: readonly Link[]): string[] {
  const partners = new Map<string, Set<string>>();
  for (const [a, b] of links) {
    partners.set(a, (partners.get(a) ?? new Set()).add(b));
    partners.set(b, (partners.get(b) ?? new Set()).add(a));
  }
  const placed = new Set<string>();
  const left = (branch: string) => [...partners.get(branch)!].filter((partner) => !placed.has(partner));
  const walk = (branch: string) => {
    placed.add(branch);
    for (let open = left(branch); open.length > 0; open = left(branch)) {
      walk(open.reduce((best, partner) => (left(partner).length > left(best).length ? partner : best)));
    }
  };
  const byFewest = [...partners.keys()].sort((a, b) => partners.get(a)!.size - partners.get(b)!.size);
  for (const branch of byFewest) if (!placed.has(branch)) walk(branch);
  return [...placed];
}

const linkOf = ({ a, b }: ConflictPair): Link => [a.branch, b.branch];

/** The branches of a read from the top of the map down. */
export function branchRows(read: ReadAnswer): BranchRow[] {
  const between = read.pairs.filter((pair) => !pair.bIsBase);
  const clashing = [
    ...besidePartners(between.filter((pair) => pair.quiet.length === 0).map(linkOf)),
    ...besidePartners(between.filter((pair) => pair.quiet.length > 0).map(linkOf)),
  ];
  const sharing = besidePartners(sharedPairs(read).map(({ a, b }) => [a, b]));
  const sides = read.pairs.flatMap(({ a, b, bIsBase }) => (bIsBase ? [a] : [a, b]));
  const inOrder = new Set([
    ...clashing,
    ...sharing,
    ...sides.map(({ branch }) => branch),
    ...read.compared.map(({ branch }) => branch),
    ...[...read.untried, ...read.clean].flatMap(({ a, b }) => [a, b]),
  ]);
  inOrder.delete(read.base);
  const isClashing = new Set(clashing);
  const rows = [...inOrder].map((branch): BranchRow => {
    const side = sides.find((each) => each.branch === branch);
    const known = read.compared.find((each) => each.branch === branch);
    const baseClash = read.pairs.find((pair) => pair.bIsBase && pair.a.branch === branch) ?? null;
    const untriedHere = read.untried.filter(({ a, b }) => a === branch || b === branch);
    const untried = untriedHere.find((pair) => pair.branch === branch) ?? untriedHere[0] ?? null;
    return {
      branch,
      path: side?.path ?? known?.path ?? null,
      agent: side?.agent ?? known?.agent ?? null,
      standing: isClashing.has(branch) ? 'clash' : baseClash ? 'baseClash' : untried ? 'untried' : 'arrives',
      baseClash,
      untried,
    };
  });
  const isQuiet = (row: BranchRow) => (row.baseClash && row.baseClash.quiet.length > 0 ? 1 : 0);
  return STANDINGS.flatMap((standing) => rows.filter((row) => row.standing === standing).sort((a, b) => (standing === 'baseClash' ? isQuiet(a) - isQuiet(b) : 0)));
}

/** Pairs that merge and still changed files in common, drawn while nothing conflicts; most files first. */
export function sharedPairs(read: ReadAnswer): CleanPair[] {
  if (read.pairs.length > 0) return [];
  return read.clean.filter(({ a, b, files }) => files.length > 0 && a !== read.base && b !== read.base).sort((a, b) => b.files.length - a.files.length);
}

/** `rows` with a long run of quiet branches folded behind one row, unless the person opened it. */
export function foldedRows(rows: readonly BranchRow[], opened: ReadonlySet<Standing>): MapRow[] {
  return STANDINGS.flatMap((standing): MapRow[] => {
    const group = rows.filter((row) => row.standing === standing);
    if ((standing !== 'untried' && standing !== 'arrives') || group.length <= FOLDED_PAST) return group;
    const isOpen = opened.has(standing);
    return [...(isOpen ? group : group.slice(0, SHOWN_OF_FOLDED)), { standing, hidden: group.length - SHOWN_OF_FOLDED, isOpen }];
  });
}

const HUES = [1, 2, 3, 4, 5] as const;
export type Hue = (typeof HUES)[number];

/** The hue of each branch: the one used furthest from its row. One it had `before` stays, so no line changes colour under the person's eyes. */
export function branchHues(branches: readonly string[], before: ReadonlyMap<string, Hue>): ReadonlyMap<string, Hue> {
  const row = branches.map((branch) => before.get(branch));
  const hues = new Map(before);
  branches.forEach((branch, at) => {
    const apart = (hue: Hue) => Math.min(...row.map((other, place) => (other === hue ? Math.abs(place - at) : Infinity)));
    const hue = (row[at] ??= HUES.reduce((best, each) => (apart(each) > apart(best) ? each : best)));
    hues.set(branch, hue);
  });
  return hues;
}
