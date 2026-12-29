/**
 * Whether an older commit's result still stands for the release: what changed since then, and whether
 * any of it could have changed that result. It sits here because the release jobs check out only this
 * folder and `scripts/desktop`.
 */

/** GitHub lists at most this many files of a comparison or a commit, so a full list may be cut. */
const LISTED_FILES = 300;
/** Each commit after the older one costs a question to GitHub; a longer history is not asked about. */
const ASKED_COMMITS = 40;

const isInCrateTests = (file) => /^src-tauri\/(?:crates\/[a-z0-9-]+\/)?tests\/./.test(file);
/** The Rust files compiled for tests alone (`empty-unshipped-tests.test.mjs`), beside a crate's code or in its own `tests/`. */
export const isRustTest = (file) => /^src-tauri\/(?:crates\/[a-z0-9-]+\/)?(?:tests\/.+\.rs$|src\/(?:.+\/)?(?:tests\.rs|[a-z0-9_]+_tests\.rs|tests\/.+\.rs)$)/.test(file);
const isUnitTest = (file) => /^(?:app|src|scripts)\/.+\.(?:test|spec)\.(?:ts|tsx|mjs|js)$/.test(file);
const isContractTest = (file) => /^tests\/contract\/.+\.contract\.test\.ts$/.test(file);
/** Tests nothing that ships is built from. The build reads `tests/fixtures`, so that folder is not here. */
const isUnshippedTest = (file) => /^tests\/(?:contract|e2e)\/./.test(file) || isInCrateTests(file) || isRustTest(file) || isUnitTest(file);
/** What no crate reads (`rust-impact.test.mjs`). One reads the page's own unit tests, and the Rust workflow runs some of `scripts/`, so neither is here. */
const isUnreadByRust = (file) => /^tests\/e2e\/.+\.spec\.ts$/.test(file)
  || isContractTest(file)
  || (/^\.github\/workflows\/[\w-]+\.yml$/.test(file) && file !== ".github/workflows/windows-beta-check.yml");
/** Tests of another runner, which no browser spec reads (`later-changes.test.mjs`). A crate's test data is not here, since specs read some. */
const isUnreadByBrowserSuite = (file) => isRustTest(file) || isUnitTest(file) || isContractTest(file);

/** What a result was made from, as the files a later commit may change without touching it. */
export const UNTOUCHED_BY = Object.freeze({ releaseFiles: isUnshippedTest, rustTests: isUnreadByRust, browserSuite: isUnreadByBrowserSuite });

/** Why this list of changed files could change the result, or nothing. A rename counts by both its names. */
function fileProblems(files, isHarmless, where) {
  if (!Array.isArray(files)) return [`the files ${where} changed could not be read`];
  if (files.length >= LISTED_FILES) return [`${where} changed too many files to read them all`];
  const names = files.flatMap((file) => [file?.filename, ...(file?.previous_filename ? [file.previous_filename] : [])]);
  const others = names.filter((name) => typeof name !== "string" || !isHarmless(name));
  return others.length === 0 ? [] : [`${where} changed ${others.slice(0, 3).join(", ")}${others.length > 3 ? ` and ${others.length - 3} more` : ""}`];
}

/**
 * Why the older commit's result may not stand for the release, or nothing. `compare` is GitHub's
 * comparison from the older commit to the release and `filesOf(sha)` the files one commit changed. The
 * release must contain the older commit. The two may differ only in harmless files, and so must every
 * commit between them that is no merge, since the app's documents show the dates Git history gives them.
 */
export function laterChangeProblems(compare, { filesOf, isHarmless }) {
  if (compare?.status === "identical") return [];
  if (compare?.status !== "ahead") return [`the release does not contain the built commit (${compare?.status ?? "unknown"})`];
  const commits = compare.commits ?? [];
  if (commits.length === 0 || commits.length !== compare.total_commits) return ["the commits after the built one could not all be read"];
  const difference = fileProblems(compare.files, isHarmless, "the release");
  if (difference.length > 0) return difference;
  const changes = commits.filter((commit) => (commit?.parents ?? []).length < 2);
  if (changes.length > ASKED_COMMITS) return [`${changes.length} commits came after the built one, too many to read each`];
  return changes.flatMap(({ sha }) => fileProblems(filesOf(sha), isHarmless, `commit ${String(sha).slice(0, 12)}`));
}
