/**
 * The pull request that makes `/download` name a published release, opened with the credentials that
 * pushed the tag. The generator reads the published release for real sizes and SHA-256 values. It works
 * in a checkout of its own, so the person's branch and files stay as they are.
 */
import { RELEASE_FACTS_FILES } from "../../download/release-facts-files.mjs";
import { ghBin } from "../release-status/command-runners.mjs";
import { withOwnCheckout } from "./own-checkout.mjs";
import { attempt, gitBin, pnpmBin } from "./programs.mjs";

/** `pnpm pr:land` starts the website once a branch of this name is merged (`merge-green.mjs`). */
export const downloadFactsBranch = (tag) => `chore/download-facts-${tag}`;

/** Commits and pushes the regenerated facts: null, `current` when main already names the release, or why it failed. */
function pushFacts({ run }, { tag, home, branch }) {
  const regenerate = ["download:release-facts", "--", `--tag=${tag}`];
  return withOwnCheckout({ run, home, commit: "origin/main" }, (cwd) => {
    const tried = (bin, args) => attempt(run, bin, args, { cwd });
    const made = tried(pnpmBin(), regenerate);
    if (!made.ok) return { why: `could not regenerate ${RELEASE_FACTS_FILES.join(" and ")}: ${made.output}` };
    const changed = tried(gitBin(), ["status", "--porcelain", "--", ...RELEASE_FACTS_FILES]);
    if (!changed.ok) return { why: `could not read what changed: ${changed.output}` };
    if (!changed.output) return { current: true };
    const steps = [
      // The commit and push hooks check types and need the packages.
      [pnpmBin(), ["install", "--frozen-lockfile", "--prefer-offline"]],
      [gitBin(), ["add", "--", ...RELEASE_FACTS_FILES]],
      [gitBin(), ["commit", "--quiet", "-m", `chore: point /download at ${tag}`]],
      [gitBin(), ["push", "--quiet", "origin", `HEAD:refs/heads/${branch}`]],
    ];
    for (const [bin, args] of steps) {
      const step = tried(bin, args);
      if (!step.ok) return { why: `${bin} ${args.join(" ")} failed: ${step.output}` };
    }
    return {};
  });
}

/**
 * Opens it: `{ state: "opened", number }`, `{ state: "current" }`, or `{ state: "failed", why }`. A
 * branch an interrupted try already pushed is taken as it is. It never exits: the release is published.
 */
export function openDownloadFacts(io, { repo, tag, home }) {
  const { run, log } = io;
  const branch = downloadFactsBranch(tag);
  const failed = (why) => {
    log(why);
    log("the release is fine; only the /download refresh is left. Try it again, it goes on where it stopped:");
    log(`  pnpm desktop:release-run -- --tag=${tag} --refresh-only`);
    return { state: "failed", why };
  };
  log(`refreshing /download for ${tag}`);
  const fetched = attempt(run, gitBin(), ["fetch", "--quiet", "--no-write-fetch-head", "origin", "main"], { cwd: home });
  if (!fetched.ok) return failed(`could not fetch main: ${fetched.output}`);
  const pushed = attempt(run, gitBin(), ["ls-remote", "origin", `refs/heads/${branch}`], { cwd: home });
  if (!pushed.ok) return failed(`could not ask GitHub for ${branch}: ${pushed.output}`);
  if (pushed.output) {
    log(`${branch} is on GitHub already; opening its pull request`);
  } else {
    let made;
    try {
      made = pushFacts(io, { tag, home, branch });
    } catch (error) {
      made = { why: error instanceof Error ? error.message : String(error) };
    }
    if (made.why) return failed(made.why);
    if (made.current) {
      log(`${RELEASE_FACTS_FILES.join(" and ")} already match ${tag}; nothing to open`);
      return { state: "current" };
    }
  }
  const pull = attempt(run, ghBin(), [
    "pr", "create", "--draft", "--repo", repo, "--head", branch, "--base", "main",
    "--title", `chore: point /download at ${tag}`,
    "--body",
    `Regenerated after ${tag} was published. Byte sizes and SHA-256 values are read from the published release, not typed.\n\nWithout this the download page keeps advertising the previous build.`,
  ], { cwd: home });
  if (!pull.ok) return failed(`branch ${branch} is pushed, but its pull request could not be opened: ${pull.output}`);
  log(`/download refresh PR: ${pull.output}`);
  return { state: "opened", number: Number(/\/pull\/(\d+)\s*$/.exec(pull.output)?.[1] ?? 0) || null };
}
