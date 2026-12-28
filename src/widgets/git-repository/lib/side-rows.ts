import type { ListedRefs, LocalBranch, Stash } from "@/shared/contract/git-history";

import { CHANGES, HISTORY, ONTOLOGY, placeId, type GitPlace } from "./git-place";
import type { ListItem } from "./list-items";

export type SideSection = "branches" | "remotes" | "tags" | "stashes" | "worktrees" | "submodules";

/** 0 for a place or a section, 1 for what a section holds, 2 for what a folder in it holds. */
export type SideLevel = 0 | 1 | 2;

export type SideRow =
  | { kind: "place"; key: string; place: GitPlace; count: number | null }
  | { kind: "section"; key: string; section: SideSection; count: number; isOpen: boolean }
  /** `branches` for a folder of local branches, whose numbers stand beside each of them. */
  | { kind: "folder"; key: string; name: string; count: number; isOpen: boolean; branches: readonly LocalBranch[] | null }
  /** The commit that is checked out alone, on no branch. */
  | { kind: "head"; key: string; hash: string }
  /** `title` is the whole name, or the folder of a worktree. `isDropped`: a deleted stash that can still be put back. `isLeft`: a commit a switch left on no branch. */
  | { kind: "name"; key: string; place: GitPlace; level: SideLevel; name: string; title: string; branch: LocalBranch | null; isDropped?: true; isLeft?: true }
  /** Nothing opens: the commit it is set to stands beside it. */
  | { kind: "submodule"; key: string; path: string; hash: string }
  | { kind: "note"; key: string; says: "noStashes" | "noMatch" }
  /** Names past those that are read. */
  | { kind: "note"; key: string; says: "more"; count: number };

/** More names than this are looked for by typing. */
export const NAMES_AT_A_LOOK = 8;
/** The names a repository gives its main branch where nothing else says which it is. */
const DEFAULT_BRANCHES = ["main", "master"];

/** The part of a branch's name that stands for its folder; `null` for one of none. */
export function folderOfBranch(name: string): string | null {
  const slash = name.indexOf("/");
  return slash > 0 ? name.slice(0, slash) : null;
}

/** The folders of the local branches: a name's first part that two of them or more share. The checked-out one stands over all. */
function foldersOf(branches: readonly LocalBranch[]): ReadonlySet<string> {
  const held = new Map<string, number>();
  for (const branch of branches) {
    const folder = branch.isCurrent ? null : folderOfBranch(branch.name);
    if (folder !== null) held.set(folder, (held.get(folder) ?? 0) + 1);
  }
  return new Set([...held].flatMap(([folder, count]) => (count > 1 ? [folder] : [])));
}

/** The sections and folders a place stands under, which open when it does. */
export function foldsOver(refs: ListedRefs, place: GitPlace): string[] {
  switch (place.kind) {
    case "branch": {
      const folder = refs.branches.some((each) => each.name === place.name && each.isCurrent) ? null : folderOfBranch(place.name);
      return folder === null || !foldersOf(refs.branches).has(folder) ? ["branches"] : ["branches", `branches/${folder}`];
    }
    case "remote": {
      const remote = refs.remotes.find((each) => each.branches.some((branch) => `${each.name}/${branch.name}` === place.name));
      return remote ? ["remotes", `remotes/${remote.name}`] : [];
    }
    case "tag":
      return ["tags"];
    case "stash":
      return ["stashes"];
    case "left":
      return ["branches"];
    case "worktree":
      return ["worktrees"];
    default:
      return [];
  }
}

const sum = (counts: readonly number[]) => counts.reduce((total, count) => total + count, 0);

/** The names the field looks among. */
export const namesIn = (refs: ListedRefs): number => refs.branches.length + refs.tags.length + sum(refs.remotes.map((remote) => remote.branches.length));

/**
 * Every line of the sidebar in order. `folds` is what a person folded or unfolded, by section and by
 * `section/folder`; while `typed` holds words everything that matches stands unfolded.
 */
export function sideRows({ refs, folds, typed, changes, hasOntology, dropped = [], left = [] }: {
  refs: ListedRefs | null;
  folds: ReadonlyMap<string, boolean>;
  typed: string;
  /** Uncommitted files; `null` before they are counted. */
  changes: number | null;
  hasOntology: boolean;
  dropped?: readonly Stash[];
  /** Commits a switch left behind on no branch. */
  left?: readonly { hash: string; title: string }[];
}): SideRow[] {
  const rows: SideRow[] = [
    { kind: "place", key: "changes", place: CHANGES, count: changes === 0 ? null : changes },
    { kind: "place", key: "history", place: HISTORY, count: null },
    ...(hasOntology ? [{ kind: "place", key: "ontology", place: ONTOLOGY, count: null } as const] : []),
  ];
  if (!refs) return rows;
  const words = typed.trim().toLowerCase();
  const isLooking = words !== "";
  const matches = (name: string) => !isLooking || name.toLowerCase().includes(words);
  const isOpen = (key: string, atFirst: boolean) => isLooking || (folds.get(key) ?? atFirst);
  const places = rows.length;

  const nameRow = (place: GitPlace, level: SideLevel, name: string, title = name, branch: LocalBranch | null = null): SideRow => ({ kind: "name", key: placeId(place), place, level, name, title, branch });
  /** `count` holds what is past the read too; `matched` is what stands under it now. */
  const section = (name: SideSection, all: { count: number; left: number; matched: number }, body: () => SideRow[]) => {
    if (isLooking ? all.matched === 0 : all.count === 0 && name !== "stashes") return;
    const open = isOpen(name, name === "branches");
    rows.push({ kind: "section", key: name, section: name, count: isLooking ? all.matched : all.count + all.left, isOpen: open });
    if (!open) return;
    rows.push(...body());
    if (all.left > 0 && !isLooking) rows.push({ kind: "note", key: `${name} more`, says: "more", count: all.left });
  };

  const branches = refs.branches.filter((branch) => matches(branch.name));
  const alone = refs.head.kind === "detached" && matches(refs.head.hash) ? refs.head.hash : null;
  section("branches", { count: refs.branches.length, left: refs.leftOut.branches, matched: branches.length + (alone === null ? 0 : 1) }, () => {
    const loose: LocalBranch[] = [];
    /** Alone under its first part: it stands after the folders by its whole name. */
    const single: LocalBranch[] = [];
    const folders = new Map<string, LocalBranch[]>();
    const shared = foldersOf(refs.branches);
    for (const branch of branches) {
      const folder = branch.isCurrent ? null : folderOfBranch(branch.name);
      if (folder === null) loose.push(branch);
      else if (!shared.has(folder)) single.push(branch);
      else folders.set(folder, [...(folders.get(folder) ?? []), branch]);
    }
    const base = DEFAULT_BRANCHES.find((name) => refs.branches.some((branch) => branch.name === name));
    const wholeName = (branch: LocalBranch) => nameRow({ kind: "branch", name: branch.name }, 1, branch.name, branch.name, branch);
    const leftRows = left
      .filter(({ hash, title }) => matches(title || hash) && !refs.branches.some((branch) => branch.hash === hash))
      .map(({ hash, title }): SideRow => ({ kind: "name", key: placeId({ kind: "left", hash }), place: { kind: "left", hash }, level: 2, name: title || hash.slice(0, 7), title: title || hash, branch: null, isLeft: true }));
    const order = (branch: LocalBranch) => (branch.isCurrent ? 0 : branch.name === base ? 1 : 2);
    return [
      ...(alone === null ? [] : [{ kind: "head", key: "head", hash: alone } as const]),
      ...loose.sort((a, b) => order(a) - order(b)).flatMap((branch) => (branch.isCurrent ? [wholeName(branch), ...leftRows] : [wholeName(branch)])),
      ...[...folders].flatMap(([folder, held]): SideRow[] => {
        const key = `branches/${folder}`;
        const open = isOpen(key, false);
        return [
          { kind: "folder", key, name: folder, count: held.length, isOpen: open, branches: held },
          ...(open ? held.map((branch) => nameRow({ kind: "branch", name: branch.name }, 2, branch.name.slice(folder.length + 1), branch.name, branch)) : []),
        ];
      }),
      ...single.map(wholeName),
    ];
  });

  const remotes = refs.remotes.map((remote) => ({ ...remote, held: remote.branches.filter((branch) => matches(`${remote.name}/${branch.name}`)) }));
  section(
    "remotes",
    { count: sum(remotes.map((remote) => remote.branches.length + remote.leftOut)), left: 0, matched: sum(remotes.map((remote) => remote.held.length)) },
    () =>
      remotes.flatMap(({ name: remote, held, leftOut }): SideRow[] => {
        if (held.length === 0) return [];
        const key = `remotes/${remote}`;
        const open = isOpen(key, refs.remotes.length === 1);
        const more: SideRow[] = leftOut > 0 && !isLooking ? [{ kind: "note", key: `${key} more`, says: "more", count: leftOut }] : [];
        return [
          { kind: "folder", key, name: remote, count: held.length + (isLooking ? 0 : leftOut), isOpen: open, branches: null },
          ...(open ? [...held.map((branch) => nameRow({ kind: "remote", name: `${remote}/${branch.name}` }, 2, branch.name, `${remote}/${branch.name}`)), ...more] : []),
        ];
      }),
  );

  const tags = refs.tags.filter((tag) => matches(tag.name));
  section("tags", { count: refs.tags.length, left: refs.leftOut.tags, matched: tags.length }, () => tags.map((tag) => nameRow({ kind: "tag", name: tag.name }, 1, tag.name)));

  const stashes = refs.stashes.filter((stash) => matches(stash.message));
  const gone = dropped.filter((stash) => matches(stash.message) && !refs.stashes.some(({ hash }) => hash === stash.hash));
  section("stashes", { count: refs.stashes.length, left: refs.leftOut.stashes, matched: stashes.length + gone.length }, () => [
    ...(stashes.length === 0 ? [{ kind: "note", key: "no stashes", says: "noStashes" } as const] : stashes.map((stash) => nameRow({ kind: "stash", hash: stash.hash }, 1, stash.message))),
    ...gone.map((stash): SideRow => ({ kind: "name", key: placeId({ kind: "stash", hash: stash.hash }), place: { kind: "stash", hash: stash.hash }, level: 1, name: stash.message, title: stash.message, branch: null, isDropped: true })),
  ]);

  // The folder that is open is one of them, and alone it says nothing.
  const worktrees = refs.worktrees.filter((worktree) => matches(worktree.folderName) || (isLooking && matches(worktree.branch ?? "")));
  section("worktrees", { count: refs.worktrees.length > 1 ? refs.worktrees.length : 0, left: refs.leftOut.worktrees, matched: refs.worktrees.length > 1 ? worktrees.length : 0 }, () =>
    worktrees.map((worktree) => nameRow({ kind: "worktree", path: worktree.path }, 1, worktree.folderName, worktree.path)),
  );

  const submodules = refs.submodules.filter((submodule) => matches(submodule.path));
  section("submodules", { count: refs.submodules.length, left: refs.leftOut.submodules, matched: submodules.length }, () =>
    submodules.map(({ path, hash }) => ({ kind: "submodule", key: `submodule:${path}`, path, hash })),
  );

  if (isLooking && rows.length === places) rows.push({ kind: "note", key: "no match", says: "noMatch" });
  return rows;
}

const SIDE_ROW_HEIGHT = 28;
const OVER_THE_BRANCHES = 16;

/** The lines with their heights: the branches stand apart from what is over and under them. */
export function sideItems(rows: readonly SideRow[]): ListItem[] {
  const sections = rows.filter((row) => row.kind === "section");
  const apart = new Set<SideRow>(sections.filter((row, at) => at === 0 || sections[at - 1]?.section === "branches"));
  return rows.flatMap((row, index): ListItem[] => {
    const line: ListItem = { kind: "row", key: row.key, height: SIDE_ROW_HEIGHT, index };
    const isApart = apart.has(row) || (row.kind === "note" && row.says === "noMatch");
    return isApart ? [{ kind: "gap", key: `over ${row.key}`, height: OVER_THE_BRANCHES }, line] : [line];
  });
}

/** The row Left goes to from one that does not fold: what it stands under. */
export function rowOver(rows: readonly SideRow[], index: number): number {
  const levelOf = (row: SideRow) => (row.kind === "section" || row.kind === "place" ? 0 : row.kind === "folder" || row.kind === "submodule" || row.kind === "head" || row.kind === "note" ? 1 : row.level);
  const level = levelOf(rows[index]!);
  for (let above = index - 1; above >= 0; above -= 1) if (levelOf(rows[above]!) < level) return above;
  return index;
}

/** Commits of the branch it follows that it lacks, as of the last fetch; 0 also where Git took too long to count. */
export const behindOf = (branch: LocalBranch | null): number => (branch?.upstream?.kind === "held" ? (branch.upstream.apart?.behind ?? 0) : 0);
