import type { ListedRefs, LocalBranch, PastDefault, Stash } from "@/shared/contract/git-history";

import type { AgentState } from "./agents-on-branches";
import { BRANCHES_AT_A_LOOK, type BranchesByNeed } from "./branches-by-need";
import { AGENTS, CHANGES, GITHUB, HISTORY, ONTOLOGY, placeId, type GitPlace, type OwnPlace } from "./git-place";
import type { ListItem } from "./list-items";

/** What the foot of the sidebar holds. */
export type FootSection = "remotes" | "tags" | "stashes" | "worktrees" | "submodules";
export type SideSection = "branches" | FootSection;

/** 0 for a place or a section, 1 for what a section holds, 2 for what is folded into that. */
export type SideLevel = 0 | 1 | 2;

/** The rest of a list too long for one look, and the groups of branches that fold. */
type FoldedBranches = "moreAgents" | "moreBranches" | BranchGroup;
export type BranchGroup = "elsewhere" | "merged" | "landed";

export interface NameRow {
  kind: "name";
  key: string;
  place: GitPlace;
  level: SideLevel;
  name: string;
  /** The whole name, or the folder of a worktree. */
  title: string;
  /** What it is one of. */
  section: SideSection;
  branch: LocalBranch | null;
  agent: AgentState | null;
  /** Commits that the default branch does not hold; `null` where that is not known. */
  commits: number | null;
  /** Which of the two it is, where that is known. */
  standing?: "notMerged" | "merged";
  /** It stands on a ground of its own, two lines high. */
  isCard?: true;
  /** So many branches, it and those after it, are not merged yet, which is said over it. */
  leads?: number;
  /** When a stash was made: two of one branch differ in nothing else here. */
  madeAt?: string | null;
  /** A deleted stash that can still be put back. */
  isDropped?: true;
  /** A commit a switch left on no branch. */
  isLeft?: true;
}

/** One of the page's own places; `count` is its uncommitted files, where there are any. */
export interface PlaceRow {
  kind: "place";
  key: string;
  place: OwnPlace;
  count: number | null;
}

export type SideRow =
  | PlaceRow
  | { kind: "section"; key: string; section: SideSection; count: number; isOpen: boolean }
  /** A remote. */
  | { kind: "folder"; key: string; name: string; count: number; isOpen: boolean }
  | { kind: "fold"; key: string; holds: FoldedBranches; count: number; isOpen: boolean }
  | NameRow
  /** Nothing opens: the commit it is set to stands beside it. */
  | { kind: "submodule"; key: string; path: string; hash: string }
  | { kind: "note"; key: string; says: "noStashes" | "noMatch" }
  /** Names past those that are read. */
  | { kind: "note"; key: string; says: "more"; count: number };

/** More names than this are looked for by typing. */
export const NAMES_AT_A_LOOK = 8;
const AGENTS_AT_A_LOOK = 5;
/** A longer list of merged branches is folded at first. */
const MERGED_AT_A_LOOK = 5;

const FOLD_KEY: Readonly<Record<FoldedBranches, string>> = { moreAgents: "branches/agents", moreBranches: "branches/more", elsewhere: "branches/elsewhere", merged: "branches/merged", landed: "branches/landed" };

/** What a place is folded into, which opens when it does. */
export function foldsOver(refs: ListedRefs, need: BranchesByNeed, place: GitPlace): string[] {
  switch (place.kind) {
    case "branch": {
      const isAt = (branches: readonly LocalBranch[], from = 0) => branches.findIndex((branch) => branch.name === place.name) >= from;
      if (isAt(need.withAgent.map(({ branch }) => branch), AGENTS_AT_A_LOOK)) return ["branches", FOLD_KEY.moreAgents];
      if (isAt(need.notMerged, BRANCHES_AT_A_LOOK)) return ["branches", FOLD_KEY.moreBranches];
      if (isAt(need.elsewhere)) return ["branches", FOLD_KEY.elsewhere];
      if (isAt(need.merged)) return ["branches", FOLD_KEY.merged];
      if (isAt(need.landed)) return ["branches", FOLD_KEY.landed];
      return refs.branches.some((branch) => branch.name === place.name && !branch.isCurrent) ? ["branches"] : [];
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

export interface PlaceFacts {
  /** Uncommitted files; `null` before they are counted. */
  changes: number | null;
  /** Agents of tasks changed something here. */
  hasAgents?: boolean;
  /** `origin` names GitHub. */
  hasGithub: boolean;
  hasOntology: boolean;
}

/** The page's own places in their order, each only where this repository has it. */
export const placeRows = ({ changes, hasAgents = false, hasGithub, hasOntology }: PlaceFacts): PlaceRow[] => [
  { kind: "place", key: "changes", place: CHANGES, count: changes === 0 ? null : changes },
  { kind: "place", key: "history", place: HISTORY, count: null },
  ...(hasAgents ? [{ kind: "place", key: "agents", place: AGENTS, count: null } as const] : []),
  ...(hasGithub ? [{ kind: "place", key: "github", place: GITHUB, count: null } as const] : []),
  ...(hasOntology ? [{ kind: "place", key: "ontology", place: ONTOLOGY, count: null } as const] : []),
];

interface SideFacts extends PlaceFacts {
  refs: ListedRefs | null;
  need: BranchesByNeed | null;
  past: PastDefault | null | undefined;
  /** What a person folded or unfolded, by section and by what stands in one. */
  folds: ReadonlyMap<string, boolean>;
  typed: string;
  dropped?: readonly Stash[];
  /** Commits a switch left behind on no branch. */
  left?: readonly { hash: string; title: string }[];
}

type SideName = Pick<NameRow, "place" | "section" | "name"> & Partial<NameRow>;
const nameRow = (said: SideName): NameRow => ({ kind: "name", key: placeId(said.place), title: said.name, level: 1, branch: null, agent: null, commits: null, ...said });

/** Every line of the sidebar in order: the places, the branches, the foot. While `typed` holds words, what matches stands flat instead of the branches. */
export function sideRows({ refs, need, past, folds, typed, dropped = [], left = [], ...facts }: SideFacts): SideRow[] {
  const places: SideRow[] = placeRows(facts);
  if (!refs || !need) return places;
  const words = typed.trim().toLowerCase();
  const isLooking = words !== "";

  const merged = new Set([...need.merged, ...need.landed]);
  const notMerged = new Set(need.isParted ? need.notMerged : []);
  const standingOf = (branch: LocalBranch) => (merged.has(branch) ? "merged" : notMerged.has(branch) ? "notMerged" : undefined);
  const branchRow = (branch: LocalBranch, more: Partial<NameRow> = {}) =>
    nameRow({ place: { kind: "branch", name: branch.name }, section: "branches", name: branch.name, branch, agent: need.changing.has(branch.name) ? "changing" : null, commits: past?.commits?.[branch.name] ?? null, standing: standingOf(branch), ...more });
  const remoteRow = (remote: string, branch: string, more: Partial<NameRow> = {}) => nameRow({ place: { kind: "remote", name: `${remote}/${branch}` }, section: "remotes", name: branch, title: `${remote}/${branch}`, ...more });
  const stashRow = ({ hash, message, isNamed, branch, madeAt }: Stash, more: Partial<NameRow> = {}) =>
    nameRow({ place: { kind: "stash", hash }, section: "stashes", name: isNamed ? message : (branch ?? message), madeAt, ...more });

  const leftRows = left
    .filter(({ hash }) => !refs.branches.some((branch) => branch.hash === hash))
    .map(({ hash, title }) => nameRow({ place: { kind: "left", hash }, section: "branches", name: title || hash.slice(0, 7), title: title || hash, isLeft: true }));
  const gone = dropped.filter((stash) => !refs.stashes.some(({ hash }) => hash === stash.hash)).map((stash) => stashRow(stash, { isDropped: true }));
  const tags = refs.tags.map((tag) => nameRow({ place: { kind: "tag", name: tag.name }, section: "tags", name: tag.name }));
  const stashes = refs.stashes.map((stash) => stashRow(stash));
  // The folder that is open is one of them, and alone it says nothing.
  const worktrees = refs.worktrees.length > 1 ? refs.worktrees : [];
  const worktreeRow = ({ path, folderName }: ListedRefs["worktrees"][number]) => nameRow({ place: { kind: "worktree", path }, section: "worktrees", name: folderName, title: path });
  const submodules = refs.submodules.map(({ path, hash }): SideRow => ({ kind: "submodule", key: `submodule:${path}`, path, hash }));

  const found = (): SideRow[] => {
    const matches = (...names: (string | null)[]) => names.some((name) => name?.toLowerCase().includes(words));
    const current = refs.branches.filter((branch) => branch.isCurrent);
    const rows = [
      ...leftRows.filter((row) => matches(row.title)),
      ...current.filter((branch) => matches(branch.name)).map((branch) => branchRow(branch)),
      ...need.withAgent.filter(({ branch }) => matches(branch.name)).map(({ branch, agent }) => branchRow(branch, { agent })),
      ...[...(need.defaultBranch ? [need.defaultBranch] : []), ...need.notMerged, ...need.elsewhere, ...need.merged, ...need.landed].filter((branch) => matches(branch.name)).map((branch) => branchRow(branch)),
      ...refs.remotes.flatMap((remote) => remote.branches.filter((branch) => matches(`${remote.name}/${branch.name}`)).map((branch) => remoteRow(remote.name, branch.name, { name: `${remote.name}/${branch.name}` }))),
      ...tags.filter((row) => matches(row.name)),
      ...[...stashes, ...gone].filter((row) => matches(row.name)),
      ...worktrees.filter((worktree) => matches(worktree.folderName, worktree.branch)).map(worktreeRow),
    ].map((row): SideRow => ({ ...row, level: 0 }));
    rows.push(...submodules.filter((row) => row.kind === "submodule" && matches(row.path)));
    return rows.length > 0 ? rows : [{ kind: "note", key: "no match", says: "noMatch" }];
  };

  const fold = (holds: FoldedBranches, held: readonly NameRow[], isOpenAtFirst = false): SideRow[] => {
    if (held.length === 0) return [];
    const isOpen = folds.get(FOLD_KEY[holds]) ?? isOpenAtFirst;
    return [{ kind: "fold", key: FOLD_KEY[holds], holds, count: held.length, isOpen }, ...(isOpen ? held.map((row) => ({ ...row, level: 2 as const })) : [])];
  };
  const branches = (): SideRow[] => {
    const cards = need.withAgent.map(({ branch, agent }) => branchRow(branch, { agent, isCard: true }));
    const others = need.notMerged.map((branch, at) => branchRow(branch, at === 0 && need.isParted ? { leads: need.notMerged.length } : {}));
    return [
      ...leftRows,
      ...cards.slice(0, AGENTS_AT_A_LOOK),
      ...fold("moreAgents", cards.slice(AGENTS_AT_A_LOOK)),
      ...(need.defaultBranch ? [branchRow(need.defaultBranch)] : []),
      ...others.slice(0, BRANCHES_AT_A_LOOK),
      ...fold("moreBranches", others.slice(BRANCHES_AT_A_LOOK)),
      ...fold("elsewhere", need.elsewhere.map((branch) => branchRow(branch))),
      ...fold("merged", need.merged.map((branch) => branchRow(branch)), need.merged.length <= MERGED_AT_A_LOOK),
      ...fold("landed", need.landed.map((branch) => branchRow(branch)), need.landed.length <= MERGED_AT_A_LOOK),
    ];
  };

  const rows = [...places];
  /** `out` counts what is past the read. */
  const section = (name: SideSection, count: number, out: number, body: () => SideRow[]) => {
    const isOpen = !(isLooking && name !== "branches") && (folds.get(name) ?? name === "branches");
    rows.push({ kind: "section", key: name, section: name, count: count + out, isOpen });
    if (!isOpen) return;
    rows.push(...body());
    if (out > 0) rows.push({ kind: "note", key: `${name} more`, says: "more", count: out });
  };
  if (isLooking) rows.push(...found());
  else section("branches", refs.branches.length, refs.leftOut.branches, branches);

  if (refs.remotes.length > 0)
    section("remotes", sum(refs.remotes.map((remote) => remote.branches.length + remote.leftOut)), 0, () =>
      refs.remotes.flatMap(({ name: remote, branches: held, leftOut }): SideRow[] => {
        if (held.length === 0) return [];
        const key = `remotes/${remote}`;
        const isOpen = folds.get(key) ?? refs.remotes.length === 1;
        return [
          { kind: "folder", key, name: remote, count: held.length + leftOut, isOpen },
          ...(isOpen ? held.map((branch) => remoteRow(remote, branch.name, { level: 2 })) : []),
          ...(isOpen && leftOut > 0 ? [{ kind: "note", key: `${key} more`, says: "more", count: leftOut } as const] : []),
        ];
      }),
    );
  if (tags.length > 0) section("tags", tags.length, refs.leftOut.tags, () => tags);
  section("stashes", stashes.length, refs.leftOut.stashes, () => [...(stashes.length === 0 ? [{ kind: "note", key: "no stashes", says: "noStashes" } as const] : stashes), ...gone]);
  if (worktrees.length > 0) section("worktrees", worktrees.length, refs.leftOut.worktrees, () => worktrees.map(worktreeRow));
  if (submodules.length > 0) section("submodules", submodules.length, refs.leftOut.submodules, () => submodules);
  return rows;
}

/** The three lists of the sidebar, each with the rows it holds, by their place among all of them. */
export interface SideParts {
  places: number[];
  branches: number[];
  foot: { head: number; body: number[] }[];
}

export function sideParts(rows: readonly SideRow[]): SideParts {
  const parts: SideParts = { places: [], branches: [], foot: [] };
  for (const [index, row] of rows.entries()) {
    const open = parts.foot.at(-1);
    if (row.kind === "place") parts.places.push(index);
    else if (row.kind === "section" && row.section !== "branches") parts.foot.push({ head: index, body: [] });
    else if (open) open.body.push(index);
    else parts.branches.push(index);
  }
  return parts;
}

export const PLACE_HEIGHT = 30;
export const SIDE_ROW_HEIGHT = 28;
const TITLE_HEIGHT = 36;
/** A group's head of 32, and the room over it. */
const GROUP_HEIGHT = 38;
const CARD_HEIGHT = 48;
const UNDER_A_CARD = 4;
const UNDER_THE_CARDS = 6;

export const isGroupOf = (holds: FoldedBranches): holds is BranchGroup => holds === "elsewhere" || holds === "merged" || holds === "landed";
const isCard = (row: SideRow | undefined) => row?.kind === "name" && row.isCard === true;

/** The lines of one list with their heights. `sayLeads` words what stands over the branches that are not merged. */
export function sideItems(rows: readonly SideRow[], part: readonly number[], sayLeads: (count: number) => { text: string; beside: string }): ListItem[] {
  return part.flatMap((index, at): ListItem[] => {
    const row = rows[index]!;
    const isGroup = row.kind === "fold" && isGroupOf(row.holds);
    const line: ListItem = { kind: "row", key: row.key, height: row.kind === "section" ? TITLE_HEIGHT : isGroup ? GROUP_HEIGHT : isCard(row) ? CARD_HEIGHT + UNDER_A_CARD : SIDE_ROW_HEIGHT, index };
    const before: ListItem[] = [];
    if (at > 0 && isCard(rows[part[at - 1]!]) && !isCard(row) && !(row.kind === "fold" && row.holds === "moreAgents")) before.push({ kind: "gap", key: "under the cards", height: UNDER_THE_CARDS });
    if (row.kind === "name" && row.leads !== undefined) before.push({ kind: "heading", key: "not merged", height: GROUP_HEIGHT, ...sayLeads(row.leads) });
    return [...before, line];
  });
}

/** The row Left goes to from one that does not fold: what it stands under. */
export function rowOver(rows: readonly SideRow[], index: number): number {
  const levelOf = (row: SideRow) => (row.kind === "section" || row.kind === "place" ? 0 : row.kind === "name" ? row.level : 1);
  const level = levelOf(rows[index]!);
  for (let above = index - 1; above >= 0; above -= 1) if (levelOf(rows[above]!) < level) return above;
  return index;
}

/** Commits of the branch it follows that it lacks, as of the last fetch; 0 also where Git took too long to count. */
export const behindOf = (branch: LocalBranch | null): number => (branch?.upstream?.kind === "held" ? (branch.upstream.apart?.behind ?? 0) : 0);
