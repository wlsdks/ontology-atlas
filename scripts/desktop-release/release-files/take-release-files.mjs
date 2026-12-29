#!/usr/bin/env node
/**
 * Refuses a release file that its build (`BUILDS`) did not make from this release's sources in the run
 * it was downloaded from, then reports the digests the signing jobs check. It asks GitHub about both runs
 * again instead of trusting the job that found them. Any doubt exits 1: nothing is signed.
 *
 *   node scripts/desktop-release/release-files/take-release-files.mjs --sha=<commit> --tree=<tree>
 *     [--channel=stable|beta] --windows-linux-run=<id> --macos-run=<id>
 *     --dir=<folder holding `windows-linux` and `macos`, each a run's artifacts> [--version=X.Y.Z]
 */
import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  BUILDS,
  CHANNEL,
  OBJECT_ID,
  REPO,
  attestationArgs,
  attestationProblems,
  expectedReleaseFiles,
  filesOfBuild,
  folderProblems,
  ghJson,
  parseOptions,
  readLaterChanges,
  readRun,
  runProblems,
  sha256Of,
} from "./release-files.mjs";

const RUN_ID = /^[1-9]\d*$/;

/** Every reason to refuse one build's folder, whether all of them are questions GitHub left unanswered, and each file's digest. */
export function judgeReleaseFiles({ build, repo, sha, runId, version, dir, run, laterChanges, verify }) {
  const problems = runProblems(run, { repo, build }).map((problem) => `run ${runId}: ${problem}`);
  if (String(run?.id) !== String(runId)) problems.push(`GitHub answered about run ${run?.id}, not ${runId}`);
  if (problems.length === 0 && run.head_sha !== sha) problems.push(...laterChanges(run.head_sha));
  const expected = filesOfBuild(build, version);
  problems.push(...folderProblems(dir, expected));
  if (problems.length > 0) return { problems, unanswered: false, digests: {} };
  const digests = {};
  const expectedNames = Object.values(expected).flat();
  let mismatches = 0;
  for (const [artifact, names] of Object.entries(expected)) {
    for (const name of names) {
      const file = path.join(dir, artifact, name);
      const sha256 = sha256Of(file);
      digests[name] = sha256;
      let reasons;
      try {
        reasons = attestationProblems(verify(file, run.head_sha), { repo, run: runId, name, names: expectedNames, sha256 });
        mismatches += reasons.length;
      } catch (error) {
        reasons = [error instanceof Error ? error.message : String(error)];
        if (!error?.unanswered) mismatches += 1;
      }
      problems.push(...reasons.map((reason) => `${artifact}/${name}: ${reason}`));
    }
  }
  return { problems, unanswered: problems.length > 0 && mismatches === 0, digests };
}

/**
 * Both builds judged as one release. The updater's feed names one source tree for every system, and each
 * program compares it with the one inside itself, so two builds of different trees are no release.
 */
export function judgeBothBuilds(judged) {
  const problems = judged.flatMap((one) => one.problems);
  const trees = [...new Set(judged.map(({ run }) => run?.head_commit?.tree_id))];
  const isTorn = trees.length > 1 || !OBJECT_ID.pattern.test(trees[0] ?? "");
  if (isTorn) problems.push(`the two runs name no single tree they built: ${trees.join(" and ")}`);
  return {
    problems,
    unanswered: !isTorn && problems.length > 0 && judged.every((one) => one.unanswered || one.problems.length === 0),
    digests: Object.assign({}, ...judged.map((one) => one.digests)),
    builtTree: trees[0],
  };
}

/** What a person does about a refusal. Building again over an outage would throw away a good build. */
export const refusalAdvice = ({ unanswered }) => (unanswered
  ? "GitHub did not answer, so nothing is proven either way: rerun this job."
  : "A named mismatch: delete the run it names, build again with pnpm desktop:release-prepare -- --ref=<the tag>, then dispatch the release again.");

/**
 * The outputs the signing and staging jobs compare their bytes with, and the tree the programs name
 * inside, which the updater's feed has to repeat or an installed app is offered its own version.
 */
export function takenOutputs(digests, version, builtTree) {
  const expected = expectedReleaseFiles(version);
  const sums = (output, ...artifacts) => [
    `${output}<<SHA256SUMS`,
    ...artifacts.flatMap((artifact) => expected[artifact]).map((name) => `${digests[name]}  ${name}`),
    "SHA256SUMS",
  ];
  return [
    `built_tree=${builtTree}`,
    `macos_sha256=${digests["macos-unsigned.tar"]}`,
    ...sums("linux_sha256sums", "release-files-linux"),
    ...sums("windows_sha256sums", "release-files-windows"),
    ...sums("windows_mcp_sha256sums", "release-files-mcp-windows-x64"),
    ...sums("linux_mcp_sha256sums", "release-files-mcp-linux-x64", "release-files-mcp-linux-arm64"),
    ...sums("macos_mcp_sha256sums", "release-files-mcp-macos-x64"),
    "",
  ].join("\n");
}

function main() {
  const { version: packaged } = JSON.parse(readFileSync("package.json", "utf8"));
  const options = parseOptions(process.argv.slice(2), {
    repo: REPO,
    sha: OBJECT_ID,
    tree: OBJECT_ID,
    channel: CHANNEL,
    "windows-linux-run": { pattern: RUN_ID },
    "macos-run": { pattern: RUN_ID },
    dir: { pattern: /./ },
    version: { pattern: /^\d+\.\d+\.\d+$/, fallback: packaged },
  });
  const { repo, sha, tree, dir, version } = options;
  const judgeBuild = (build, runId) => {
    const run = readRun(repo, runId);
    const judged = judgeReleaseFiles({
      build,
      repo,
      sha,
      runId,
      version,
      dir: path.join(dir, build.folder),
      run,
      laterChanges: (from) => readLaterChanges({ repo, from, to: sha, channel: options.channel }),
      verify: (file, commit) => ghJson(attestationArgs({ file, repo, commit, build })),
    });
    return { ...judged, run };
  };
  const { problems, unanswered, digests, builtTree } = judgeBothBuilds([
    judgeBuild(BUILDS.windowsAndLinux, options["windows-linux-run"]),
    judgeBuild(BUILDS.macos, options["macos-run"]),
  ]);
  if (problems.length > 0) {
    throw new Error(`these files may not be released:\n${problems.map((problem) => `  ${problem}`).join("\n")}\n${refusalAdvice({ unanswered })}`);
  }
  for (const [name, digest] of Object.entries(digests)) console.log(`[take-release-files] ${digest}  ${name}`);
  console.log(`[take-release-files] all ${Object.keys(digests).length} files were built from tree ${builtTree}, and this release is tree ${tree}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, takenOutputs(digests, version, builtTree));
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error(`[take-release-files] ${error instanceof Error ? error.message : String(error)}`);
    if (error?.unanswered) console.error(`[take-release-files] ${refusalAdvice({ unanswered: true })}`);
    process.exitCode = 1;
  }
}
