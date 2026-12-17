/** Tagged histories the release fixtures answer from, shared by the browser fake and the jsdom bridge. */
/** A tag on the read branch at `position` (0 is its tip), or off it on a commit whose parent is that position. */
export interface FixtureTag { position: number; names: string[]; offBranch?: boolean }
export interface ReleaseHistory {
  commits: number;
  tags: FixtureTag[];
  /** Line positions whose change edits the fixture vault's checkout capability. */
  checkout: number[];
}

/** Sixty changes, a beta before its final, two names on one commit, a hotfix off the branch, and a name without a version. */
export const SMALL_HISTORY: ReleaseHistory = {
  commits: 60,
  tags: [
    { position: 5, names: ['v2.0.0-rc.1'] },
    { position: 9, names: ['nightly'] },
    { position: 12, names: ['v1.2.0', 'latest'] },
    { position: 22, names: ['v1.1.1'] },
    { position: 30, names: ['v1.1.0'] },
    { position: 38, names: ['v1.1.0-beta.1'] },
    { position: 45, names: ['v1.0.1-hotfix'], offBranch: true },
    { position: 50, names: ['v1.0.0'] },
  ],
  checkout: [31, 33, 40],
};

/** 30,000 changes with a tag every sixth: 5,000 releases. */
export const LARGE_HISTORY: ReleaseHistory = {
  commits: 30_000,
  tags: Array.from({ length: 5_000 }, (_, index) => ({ position: 3 + index * 6, names: [`v${49 - Math.floor(index / 100)}.${99 - (index % 100)}.0`] })),
  checkout: [],
};
