import type { Below, BranchTwig, DrawnTree, GitPastCommit } from "@/shared/contract/git-history";
import { calendarDaysBetween } from "@/shared/lib/locale-text/calendar-days";

import { daysOfLine } from "../days-of-line";
import { COMMIT_HEIGHT, OVER_A_LINE, type ListItem } from "../list-items";
import { canOpen, type MergedCommits } from "../landed-rows";
import type { LiveBranch } from "./inks";

/** The line of a branch's name over its newest commit, and the middle of the name in it. */
export const NAME_HEIGHT = COMMIT_HEIGHT;
export const NAME_MIDDLE = NAME_HEIGHT / 2;

/** What an opened line holds so far. */
export interface OpenedLine {
  /** The newest commit of the line it was read from. */
  hash: string;
  commits: readonly GitPastCommit[];
  below: Below;
}

/** The tree with what was read of it since. */
export interface TreeRead {
  tree: DrawnTree;
  /** The commits of the trunk below the tree's own. */
  older: readonly GitPastCommit[];
  hasOlder: boolean;
  /** The opened twigs by a branch's name, and what stands below the checked-out branch's rows under `MINE`. */
  lines: ReadonlyMap<string, OpenedLine>;
}

/** No branch can have this name. */
export const MINE = "";
/** This many commits a twig or a merge opens to; a press on the row under them brings the others. */
export const OPENS_TO = 8;

export type LineState = "asked" | "refused";

export interface OpenedInTree {
  /** Lines on their way, by the name in `TreeRead.lines`, and merges by their hash. */
  states: ReadonlyMap<string, LineState>;
  /** Merges, by their hash. */
  merges: ReadonlySet<string>;
  merged: ReadonlyMap<string, MergedCommits>;
  /** Merges that stand with all they brought, and places with all their twigs. */
  whole: ReadonlySet<string>;
}

/** The line a row belongs to; `alone` for a twig whose start is on neither. */
export type LineOf = "mine" | "trunk" | "alone";

/** What a press on *n more* brings. */
export type MoreOf = { of: "line"; name: string } | { of: "merge"; hash: string } | { of: "branches"; place: string };

export type TreeRow = { key: string; line: LineOf } & (
  /** On the line itself. */
  | { kind: "commit"; commit: GitPastCommit; isOpen: boolean }
  | { kind: "twig"; commit: GitPastCommit; twig: BranchTwig; name: string; isOpen: boolean }
  /** An agent works on the branch `name`, which has no commit of its own yet: it stands on `commit`. */
  | { kind: "live"; commit: GitPastCommit; name: string }
  /** Of the twig or the merge at `under`, the key of its row; `branch` is the twig's name. */
  | { kind: "inner"; commit: GitPastCommit; under: string; branch: string | null }
  /** `count` is `null` where nobody counted them. */
  | { kind: "more"; more: MoreOf; under: string | null; count: number | null; state: LineState | null }
);

export type SectionOf = "mine" | "trunk" | "nothing" | "unknown";

export interface TreeSection {
  of: SectionOf;
  /** The trunk's go on after branches that hang on neither line. */
  isFurther: boolean;
  /** Its heading names what is checked out. */
  isCheckedOut: boolean;
  rows: TreeRow[];
}

/** The trunk is what is checked out, so one line stands for both. */
export const isTrunkMine = ({ trunk, mine }: DrawnTree): boolean =>
  trunk !== null && mine !== null && mine.rows.length === 0 && mine.hash === trunk.hash && mine.checkedOut === trunk.name;

export const branchName = (twig: BranchTwig, lines: TreeRead["lines"]): string => twig.names.find((name) => lines.has(name)) ?? twig.names[0] ?? twig.hash;

const placeOf = (on: { kind: string; hash?: string }): string => `${on.kind}:${on.hash ?? ""}`;

/** Every row of the tree in order, each branch above the commit it leaves from. */
export function treeSections(read: TreeRead, opened: OpenedInTree, live: readonly LiveBranch[] = []): TreeSection[] {
  const { tree, older, lines } = read;
  const places = new Map(tree.places.map((place) => [placeOf(place.on), place]));

  const mergeRows = (line: LineOf, commit: GitPastCommit): TreeRow[] => {
    const { hash } = commit;
    const known = opened.merged.get(hash);
    const state = opened.states.get(hash) ?? null;
    const shown = (known?.commits ?? []).slice(0, opened.whole.has(hash) ? undefined : OPENS_TO);
    const inner = shown.map((each): TreeRow => ({ kind: "inner", key: `${hash} ${each.hash}`, line, commit: each, under: hash, branch: null }));
    const left = known ? Math.max(known.more ? 1 : 0, (known.more ? (commit.brought ?? 0) : known.commits.length) - shown.length) : 0;
    if (left === 0 && state === null) return inner;
    return [...inner, { kind: "more", key: `more of ${hash}`, line, more: { of: "merge", hash }, under: hash, count: known ? left : null, state }];
  };
  const commitRows = (line: "mine" | "trunk", commit: GitPastCommit): TreeRow[] => {
    const isOpen = canOpen(commit) && opened.merges.has(commit.hash);
    return [{ kind: "commit", key: commit.hash, line, commit, isOpen }, ...(isOpen ? mergeRows(line, commit) : [])];
  };
  const twigRows = (line: LineOf, twig: BranchTwig): TreeRow[] => {
    const commit = tree.commits[twig.shows];
    if (!commit) return [];
    const name = branchName(twig, lines);
    const key = `branch ${name}`;
    const own = lines.get(name);
    const state = opened.states.get(name) ?? null;
    const row: TreeRow = { kind: "twig", key, line, commit, twig, name, isOpen: own !== undefined || state !== null };
    const inner = (own?.commits ?? []).filter(({ hash }) => hash !== twig.shows).map((each): TreeRow => ({ kind: "inner", key: `${key} ${each.hash}`, line, commit: each, under: key, branch: name }));
    const hasMore = state !== null || (own?.below.rows ?? 0) > 0;
    return [row, ...inner, ...(hasMore ? [{ kind: "more", key: `more of ${key}`, line, more: { of: "line", name }, under: key, count: own?.below.commits ?? null, state } as const] : [])];
  };
  const twigsAt = (line: LineOf, place: string): TreeRow[] => {
    const found = places.get(place);
    if (!found) return [];
    const isWhole = opened.whole.has(place);
    const twigs = isWhole ? [...found.twigs, ...found.folded] : found.twigs;
    const rows = twigs.flatMap((twig) => twigRows(line, twig));
    if (isWhole || found.folded.length === 0) return rows;
    return [...rows, { kind: "more", key: `branches of ${place}`, line, more: { of: "branches", place }, under: null, count: found.folded.length, state: null }];
  };
  const lineRows = (line: "mine" | "trunk", commits: readonly GitPastCommit[]) =>
    commits.flatMap((commit) => {
      const begun = live.filter(({ on }) => on === commit.hash).map(({ name }): TreeRow => ({ kind: "live", key: `live ${name}`, line, commit, name }));
      const twigs = [...begun, ...twigsAt(line, `${line}:${commit.hash}`)];
      // A merge that brought nothing says nothing, unless a branch leaves from it.
      return line === "trunk" && commit.brought === 0 && commit.hash !== tree.mine?.meets && twigs.length === 0 ? [] : [...twigs, ...commitRows(line, commit)];
    });
  const named = (hashes: readonly string[]) => hashes.flatMap((hash) => tree.commits[hash] ?? []);

  const sections: TreeSection[] = [];
  const { mine, trunk } = tree;
  if (mine !== null && !isTrunkMine(tree)) {
    const own = lines.get(MINE);
    const below = own?.below ?? mine.below;
    const state = opened.states.get(MINE) ?? null;
    const rows = lineRows("mine", [...named(mine.rows), ...(own?.commits ?? [])]);
    if (below.rows > 0) rows.push({ kind: "more", key: "more of mine", line: "mine", more: { of: "line", name: MINE }, under: null, count: below.commits, state });
    sections.push({ of: "mine", isFurther: false, isCheckedOut: true, rows });
  }
  const shared = trunk === null ? [] : lineRows("trunk", named(trunk.rows));
  if (shared.length > 0) sections.push({ of: "trunk", isFurther: false, isCheckedOut: isTrunkMine(tree), rows: shared });
  for (const of of ["nothing", "unknown"] as const) {
    const rows = twigsAt("alone", placeOf({ kind: of }));
    if (rows.length > 0) sections.push({ of, isFurther: false, isCheckedOut: false, rows });
  }
  const further = lineRows("trunk", older);
  const last = sections.at(-1);
  if (further.length > 0 && last?.of === "trunk") last.rows.push(...further);
  else if (further.length > 0) sections.push({ of: "trunk", isFurther: true, isCheckedOut: false, rows: further });
  return sections;
}

/** The first row of the section's own line: the branches over it leave from its newest commit, and its name stands under them. */
function ownFrom({ of, rows }: TreeSection): number {
  if (of !== "mine" && of !== "trunk") return 0;
  return Math.max(0, rows.findIndex((row) => row.kind === "commit" || (row.kind === "more" && row.under === null && row.more.of === "line")));
}

export function rowHeight(row: TreeRow): number {
  return row.kind === "twig" ? NAME_HEIGHT + COMMIT_HEIGHT : row.kind === "live" ? NAME_HEIGHT : COMMIT_HEIGHT;
}

/** The heading over the checked-out branch's commits says today itself, where the first of them is of today. */
export function beginsToday({ isCheckedOut, rows }: TreeSection, now = new Date()): boolean {
  const newest = rows.find((row) => row.kind === "commit");
  return isCheckedOut && newest?.kind === "commit" && calendarDaysBetween(Date.parse(newest.commit.isoTime), now.getTime()) === 0;
}

/** The rows of `sections` as one column of known heights, the name of each line over its newest commit and the days as `daysOfLine` names them. */
export function treeItems(sections: readonly TreeSection[], now = new Date()): { items: ListItem[]; rows: TreeRow[] } {
  const items: ListItem[] = [];
  const rows: TreeRow[] = [];
  const days = daysOfLine(now);
  for (const [at, section] of sections.entries()) {
    const name = section.isFurther ? "further" : section.of;
    const heading: ListItem = { kind: "section", key: `section ${name}`, height: NAME_HEIGHT, at };
    if (at > 0) items.push({ kind: "gap", key: `over ${name}`, height: OVER_A_LINE });
    // The checked-out branch has nothing of its own: a line says so in the place of its commits.
    if (section.rows.length === 0) items.push(heading, { kind: "held", key: `held ${name}`, height: COMMIT_HEIGHT });
    const own = ownFrom(section);
    if (at > 0) days.beginsLine();
    for (const [place, row] of section.rows.entries()) {
      if (place === own) {
        items.push(heading);
        if (beginsToday(section, now)) days.saysToday();
      }
      if (row.kind === "commit" && days.begins(row.commit.isoTime)) items.push({ kind: "day", key: `above ${row.key}`, height: COMMIT_HEIGHT, isoTime: row.commit.isoTime, at });
      const isOffDay = row.kind === "commit" ? days.isOff(row.commit.isoTime) : (row.kind === "twig" || row.kind === "inner") && days.beside(row.commit.isoTime);
      items.push({ kind: "row", key: row.key, height: rowHeight(row), index: rows.length, isOffDay });
      rows.push(row);
    }
  }
  return { items, rows };
}
