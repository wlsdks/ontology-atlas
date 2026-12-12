/**
 * Every repository file `pnpm download:release-facts` writes, repository-relative. The generator
 * writes and `--check` compares exactly these; the release watcher commits them and the release
 * workflows hand them off (`release-refreshes-download.contract.test.ts` holds the workflows to it).
 * It lives apart from the generator, which runs on import.
 */
export const RELEASE_FACTS_FILES = Object.freeze([
  "src/views/download/model/macos-release.generated.ts",
  "src/shared/config/site/release-platforms.generated.ts",
]);
