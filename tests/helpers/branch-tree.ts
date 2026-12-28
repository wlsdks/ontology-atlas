import type { BranchTwig, DrawnTree, GitPastCommit } from "@/shared/contract/git-history";

/** A branch tree as Rust answers it, from short words. */

const DAY = Date.UTC(2026, 11, 20, 9);

/** The full name of commit `n`. */
export const hashAt = (n: number): string => String(n).padStart(40, "0");

export const treeCommit = (n: number, more: Partial<GitPastCommit> = {}): GitPastCommit => ({
  hash: hashAt(n), shortHash: hashAt(n).slice(-8), subject: `fix(shop): change ${n}`, author: "Me", isoTime: new Date(DAY - n * 60_000).toISOString(),
  merge: false, brought: null, broughtBy: null, pullRequestTitle: null, tags: [], ...more,
});

export const mergeCommit = (n: number, brought: number): GitPastCommit => treeCommit(n, { subject: `Merge pull request #${n} from me/feat/part-${n}`, merge: true, brought, pullRequestTitle: `feat(shop): part ${n}` });

/** A branch whose newest commit is `n`, with `rows` rows of its own. */
export const twigAt = (name: string, n: number, rows = 1): BranchTwig => ({ names: [name], hash: hashAt(n), shows: hashAt(n), rows, commits: rows });

interface TreeWords {
  mine?: number[];
  below?: number;
  meets?: number | null;
  checkedOut?: string | null;
  /** The commit checked out, where it is not the first of `mine`. */
  head?: number;
  trunk?: number[];
  more?: boolean;
  places?: [on: DrawnTree["places"][number]["on"], twigs: BranchTwig[], folded?: BranchTwig[]][];
  inside?: DrawnTree["inside"];
  commits?: GitPastCommit[];
}

export function treeWith({ mine = [], below = 0, meets = null, checkedOut = "fix/one", head, trunk = [], more = false, places = [], inside = [], commits = [] }: TreeWords): DrawnTree {
  const twigs = places.flatMap(([, shown, folded = []]) => [...shown, ...folded]);
  const known = new Map(commits.map((commit) => [commit.hash, commit]));
  const hashes = [...mine.map(hashAt), ...trunk.map(hashAt), ...twigs.map(({ shows }) => shows)];
  return {
    mine: { checkedOut, hash: hashAt(head ?? mine[0] ?? trunk[0]!), names: checkedOut === null ? [] : [checkedOut], rows: mine.map(hashAt), commits: mine.length + below, below: { rows: below, commits: below }, meets: meets === null ? null : hashAt(meets) },
    trunk: trunk.length === 0 ? null : { name: "main", against: "main", hash: hashAt(trunk[0]!), names: ["main"], rows: trunk.map(hashAt), more },
    places: places.map(([on, shown, folded = []]) => ({ on, twigs: shown, folded })),
    inside,
    commits: Object.fromEntries(hashes.map((hash) => [hash, known.get(hash) ?? treeCommit(Number(hash))])),
    leftOut: 0,
  };
}
