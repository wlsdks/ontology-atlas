#!/usr/bin/env node
import { isReleaseTag, parseReleaseTag, RELEASE_TAG_SHAPES } from "../lib/release-tag.mjs";
import { openDownloadFacts } from "./release-run/download-facts.mjs";
import { createRun, gitBin, refuseRealProgramsUnderTest } from "./release-run/programs.mjs";
import { RELEASE_WORKFLOW, dispatchRelease, findDispatchedRun, findReleaseRun } from "./release-run/release-workflow.mjs";
import { ghBin } from "./release-status/command-runners.mjs";

const DEFAULT_REPO = "wlsdks/ontology-atlas";
const PROMOTE_WORKFLOW = "promote-release.yml";
const REGISTRY_WORKFLOW = "publish-mcp-registry.yml";
const DEFAULT_REF = "main";
const DEFAULT_ATTEMPTS = 30;
const DEFAULT_INTERVAL_MS = 5000;

function printHelp() {
  console.log(`Usage: pnpm desktop:release-run -- --tag=vX.Y.Z|vX.Y.Z-beta.N [--repo=${DEFAULT_REPO}] [--sha=COMMIT] [--workflow=${RELEASE_WORKFLOW}] [--ref=${DEFAULT_REF}] [--attempts=${DEFAULT_ATTEMPTS}] [--interval-ms=${DEFAULT_INTERVAL_MS}]
       pnpm desktop:release-run -- --tag=vX.Y.Z --promote-from=vX.Y.Z-beta.N [--repo=${DEFAULT_REPO}] [--ref=${DEFAULT_REF}]

Dispatches the macOS release workflow from the protected ref with the requested
tag as workflow_dispatch input, then watches that exact run to completion. The
run is found by its title and dispatch time on the protected ref, since it runs
main's head while the tag names the commit that is released. It starts nothing
else: \`pnpm desktop:release-prepare\` starts and judges the checks and the files,
and the release refuses a tag that lacks any of them. For a stable release,
\`pnpm desktop:release -- --ref=<version branch>\` takes every step in order, this
one included.

A vX.Y.Z-beta.N tag cuts a beta release: a GitHub pre-release with no
latest.json, which no installed app is offered and /download never names. The
command ends by printing how to promote it.

--promote-from dispatches ${PROMOTE_WORKFLOW} instead: it publishes the beta's own
bytes as vX.Y.Z once vX.Y.Z is pushed at the beta's commit and the browser suite
on that commit is green. No wait is required between the cut and promotion.

After a stable release, a direct cut or a promotion, it
refreshes what /download says about the release and opens the PR for it, using
your credentials -- the same ones that pushed the tag. Merging
that PR is what moves the public download page. A promotion also starts the MCP
Registry listing. If any of it fails the release is still fine; the command says what to
finish by hand, and --refresh-only retries just the /download part without
dispatching another release.
`);
}

function fail(message) {
  throw new Error(message);
}

const run = createRun(fail);
const log = (line) => console.log(`[desktop-release-run] ${line}`);
const io = { run, fail, log, note: (line) => console.error(`[desktop-release-run] ${line}`) };

function parsePositiveInteger(raw, label) {
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    fail(`${label} must be a positive integer, got ${raw || "(empty)"}.`);
  }
  return value;
}

function parseArgs(argv) {
  const options = {
    repo: DEFAULT_REPO,
    tag: "",
    sha: "",
    workflow: RELEASE_WORKFLOW,
    ref: DEFAULT_REF,
    attempts: DEFAULT_ATTEMPTS,
    intervalMs: DEFAULT_INTERVAL_MS,
  };
  for (const arg of argv) {
    if (arg === "--") continue;
    if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    }
    /*
     * The refresh must be retryable without re-releasing: if the watcher dies after dispatch, the only
     * other way back is a second release of a tag that already published.
     */
    if (arg === "--refresh-only") {
      options.refreshOnly = true;
      continue;
    }
    if (arg.startsWith("--repo=")) {
      options.repo = arg.slice("--repo=".length).trim();
      continue;
    }
    if (arg.startsWith("--tag=")) {
      options.tag = arg.slice("--tag=".length).trim();
      continue;
    }
    if (arg.startsWith("--promote-from=")) {
      options.promoteFrom = arg.slice("--promote-from=".length).trim();
      continue;
    }
    if (arg.startsWith("--sha=")) {
      options.sha = arg.slice("--sha=".length).trim();
      continue;
    }
    if (arg.startsWith("--workflow=")) {
      options.workflow = arg.slice("--workflow=".length).trim();
      continue;
    }
    if (arg.startsWith("--ref=")) {
      options.ref = arg.slice("--ref=".length).trim();
      continue;
    }
    if (arg.startsWith("--attempts=")) {
      options.attempts = parsePositiveInteger(arg.slice("--attempts=".length).trim(), "--attempts");
      continue;
    }
    if (arg.startsWith("--interval-ms=")) {
      options.intervalMs = parsePositiveInteger(arg.slice("--interval-ms=".length).trim(), "--interval-ms");
      continue;
    }
    fail(`unknown argument: ${arg}`);
  }
  if (!/^[^/\s]+\/[^/\s]+$/.test(options.repo)) {
    fail("--repo must use owner/name format.");
  }
  if (!isReleaseTag(options.tag)) {
    fail(`--tag must be ${RELEASE_TAG_SHAPES}, got ${options.tag || "(empty)"}.`);
  }
  options.channel = parseReleaseTag(options.tag).channel;
  if (options.promoteFrom !== undefined) {
    const from = isReleaseTag(options.promoteFrom) ? parseReleaseTag(options.promoteFrom) : null;
    if (!from || from.channel !== "beta") {
      fail(`--promote-from must name a beta tag vX.Y.Z-beta.N, got ${options.promoteFrom || "(empty)"}.`);
    }
    if (from.stableTag !== options.tag) {
      fail(`--promote-from=${options.promoteFrom} promotes to ${from.stableTag}, not ${options.tag}.`);
    }
    if (options.sha || options.refreshOnly) fail("--promote-from takes neither --sha nor --refresh-only.");
  }
  if (options.refreshOnly && options.channel === "beta") {
    fail(`${options.tag} is a beta release; /download names stable releases only, so there is nothing to refresh.`);
  }
  if (!/^[A-Za-z0-9_.-]+\.ya?ml$/.test(options.workflow)) {
    fail(`--workflow must name a GitHub Actions YAML file, got ${options.workflow || "(empty)"}.`);
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(options.ref) || options.ref.includes("..")) {
    fail(`--ref must name a protected branch, got ${options.ref || "(empty)"}.`);
  }
  if (options.sha && !/^[0-9a-f]{40}$/i.test(options.sha)) {
    fail(`--sha must be a full 40-character Git commit SHA, got ${options.sha}.`);
  }
  return options;
}

/** The tag's commit, read before the dispatch so that a tag this clone lacks stops here. */
function resolveTagSha(options) {
  if (options.sha) return options.sha;
  return run(gitBin(), ["rev-list", "-n", "1", options.tag]);
}

/** A promotion, like a release, is found by title and time. */
function findPromotionRun(options, dispatchedAt) {
  return findDispatchedRun(io, options, {
    workflow: PROMOTE_WORKFLOW,
    title: `Promote Desktop Beta ${options.promoteFrom}`,
    describe: `${options.promoteFrom} to ${options.tag}`,
    dispatchedAt,
  });
}

function refreshDownloadPage({ repo, tag }) {
  const { state } = openDownloadFacts(io, { repo, tag, home: process.cwd() });
  if (state === "opened") log("it opens as a draft; landing it with `pnpm pr:land` is what moves the public download page.");
}

function watchRun(options, workflow, runInfo) {
  console.log(`[desktop-release-run] watching ${workflow} run ${runInfo.databaseId} for ${options.repo} ${options.tag}`);
  if (runInfo.url) {
    console.log(`[desktop-release-run] ${runInfo.url}`);
  }
  run(ghBin(), ["run", "watch", String(runInfo.databaseId), "--repo", options.repo, "--exit-status"]);
  console.log(`[desktop-release-run] ${workflow} run ${runInfo.databaseId} completed successfully`);
}

/** The registry job inside the cut skips a beta tag, so a promoted release is listed from here. */
function listInMcpRegistry(options) {
  const result = run(ghBin(), [
    "workflow", "run", REGISTRY_WORKFLOW, "--repo", options.repo, "--ref", options.ref, "-f", `tag=${options.tag}`,
  ], { allowFailure: true });
  if (typeof result === "string") {
    console.log(`[desktop-release-run] started the MCP Registry listing for ${options.tag}`);
    return;
  }
  console.log(
    `[desktop-release-run] could not start the MCP Registry listing: ${(result.stderr || result.stdout || "").trim()}\n` +
      `[desktop-release-run] start it yourself: gh workflow run ${REGISTRY_WORKFLOW} --repo ${options.repo} --ref ${options.ref} -f tag=${options.tag}`,
  );
}

function runRelease(options) {
  log(`${options.tag} names ${resolveTagSha(options)}`);
  const dispatchedAt = Date.now();
  dispatchRelease(io, options);
  const runInfo = findReleaseRun(io, options, dispatchedAt);
  watchRun(options, options.workflow, runInfo);
  if (options.channel === "beta") {
    const { stableTag } = parseReleaseTag(options.tag);
    console.log(`[desktop-release-run] ${options.tag} is published as a beta release: a GitHub pre-release with no latest.json. No installed app is offered it and /download does not name it.`);
    console.log("[desktop-release-run] install it by hand from the release page. To promote these bytes to the stable release, once the browser suite on the tag is green:");
    console.log(`  git switch --detach "${options.tag}^{commit}"   # the push hook refuses a commit that is not checked out`);
    console.log(`  git tag ${stableTag} "${options.tag}^{commit}" && git push origin ${stableTag}`);
    console.log(`  pnpm desktop:release-run -- --tag=${stableTag} --promote-from=${options.tag}`);
    return;
  }
  refreshDownloadPage(options);
}

function runPromotion(options) {
  const dispatchedAt = Date.now();
  run(ghBin(), [
    "workflow", "run", PROMOTE_WORKFLOW, "--repo", options.repo, "--ref", options.ref, "-f", `beta_tag=${options.promoteFrom}`,
  ]);
  const runInfo = findPromotionRun(options, dispatchedAt);
  watchRun(options, PROMOTE_WORKFLOW, runInfo);
  console.log(`[desktop-release-run] ${options.tag} is published with the bytes of ${options.promoteFrom}`);
  listInMcpRegistry(options);
  refreshDownloadPage(options);
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  refuseRealProgramsUnderTest(fail);
  if (options.refreshOnly) {
    log(`refresh only: skipping dispatch for ${options.tag}`);
    refreshDownloadPage(options);
  } else if (options.promoteFrom) {
    runPromotion(options);
  } else {
    runRelease(options);
  }
}

try {
  main();
} catch (error) {
  console.error(`[desktop-release-run] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
