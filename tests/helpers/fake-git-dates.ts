import type { GitDatesAsk, GitDatesSince, GitPathLastChange } from '@/shared/lib/git/tauri-git';

/** A repository as `git_dates_since` answers for it: what a test commits, writes and asks. */
export interface FakeGitDates {
  /** The answer for each vault-relative document and each cited path. A path left out gets no row. */
  documents: Map<string, GitPathLastChange>;
  code: Map<string, GitPathLastChange>;
  /** The version on disk of a cited file; `v1` when left out, `null` while it is not settled. */
  stamps: Map<string, string | null>;
  /** A commit, an amend or a checkout: the history has another name. */
  history: string | null;
  asks: (GitDatesAsk & { root: string })[];
  since(root: string, ask: GitDatesAsk): Promise<GitDatesSince>;
}

export function createFakeGitDates(): FakeGitDates {
  const fake: FakeGitDates = {
    documents: new Map(),
    code: new Map(),
    stamps: new Map(),
    history: 'h1',
    asks: [],
    async since(root, ask) {
      fake.asks.push({ ...ask, root });
      if (ask.history !== null && ask.history !== fake.history) return { history: null, reset: true, rows: [] };
      const stampOf = (path: string) => {
        const stamp = fake.stamps.get(path);
        return stamp === undefined ? 'v1' : stamp;
      };
      const rowOf = (path: string, document: boolean) => {
        const change = (document ? fake.documents : fake.code).get(path);
        return change ? [{ ...change, document, stamp: document ? null : stampOf(path) }] : [];
      };
      const written = ask.seenRepoPaths.filter(({ path, stamp }) => stampOf(path) === null || stampOf(path) !== stamp);
      return {
        history: fake.history,
        reset: false,
        rows: [
          ...ask.vaultPaths.flatMap((path) => rowOf(path, true)),
          ...[...ask.repoPaths, ...written.map(({ path }) => path)].flatMap((path) => rowOf(path, false)),
        ],
      };
    },
  };
  return fake;
}

/** The paths Git was asked to date, over all asks so far. */
export function pathsAskedToDate(fake: FakeGitDates): string[] {
  return fake.asks.flatMap((ask) => [...ask.vaultPaths, ...ask.repoPaths]);
}
