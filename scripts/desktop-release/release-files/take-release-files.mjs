#!/usr/bin/env node
/**
 * Refuses a release file that `build-release-files.yml` did not build from this release's Git tree in
 * the run it was downloaded from, then reports the digests the signing jobs check. It asks GitHub about
 * the run again instead of trusting the job that found it, and it verifies files this release built
 * itself the same way. Any doubt exits 1: nothing is signed, and nothing is built again over it.
 *
 *   node scripts/desktop-release/release-files/take-release-files.mjs --sha=<commit> --tree=<tree>
 *     --run=<id> --dir=<downloaded artifacts> [--this-run=<id>] [--version=X.Y.Z]
 */
import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import {
  OBJECT_ID,
  REPO,
  attestationArgs,
  attestationProblems,
  expectedReleaseFiles,
  folderProblems,
  ghJson,
  historyProblems,
  parseOptions,
  readComparison,
  readRun,
  runProblems,
  sha256Of,
} from "./release-files.mjs";

const RUN_ID = /^[1-9]\d*$/;

/** Every reason to refuse the folder, whether all of them are questions GitHub left unanswered, and each file's digest. */
export function judgeReleaseFiles({ repo, sha, tree, runId, thisRun, version, dir, run, compare, verify }) {
  const problems = runProblems(run, { repo, tree, thisRun }).map((problem) => `run ${runId}: ${problem}`);
  if (String(run?.id) !== String(runId)) problems.push(`GitHub answered about run ${run?.id}, not ${runId}`);
  if (problems.length === 0 && run.head_sha !== sha) problems.push(...historyProblems(compare(run.head_sha)));
  const expected = expectedReleaseFiles(version);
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

/** What a person does about a refusal. Deleting a run over an outage would throw away a good build. */
export function refusalAdvice({ unanswered, runId, thisRun }) {
  if (unanswered) return "GitHub did not answer, so nothing is proven either way: rerun this job.";
  return String(runId) === String(thisRun)
    ? "This release built these files itself: find out why they differ, then dispatch the release again."
    : `A named mismatch: delete run ${runId}, then dispatch the release again so it builds new files.`;
}

/** The outputs the signing and staging jobs compare their bytes with. */
export function takenOutputs(digests, version) {
  const expected = expectedReleaseFiles(version);
  const sums = (output, ...artifacts) => [
    `${output}<<SHA256SUMS`,
    ...artifacts.flatMap((artifact) => expected[artifact]).map((name) => `${digests[name]}  ${name}`),
    "SHA256SUMS",
  ];
  return [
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
    run: { pattern: RUN_ID },
    "this-run": { pattern: /^(?:[1-9]\d*)?$/, fallback: "" },
    dir: { pattern: /./ },
    version: { pattern: /^\d+\.\d+\.\d+$/, fallback: packaged },
  });
  const { repo, sha, tree, run: runId, dir, version } = options;
  const { problems, unanswered, digests } = judgeReleaseFiles({
    repo,
    sha,
    tree,
    runId,
    thisRun: options["this-run"],
    version,
    dir,
    run: readRun(repo, runId),
    compare: (from) => readComparison(repo, from, sha),
    verify: (file, commit) => ghJson(attestationArgs({ file, repo, commit })),
  });
  if (problems.length > 0) {
    throw new Error(`these files may not be released:\n${problems.map((problem) => `  ${problem}`).join("\n")}\n${refusalAdvice({ unanswered, runId, thisRun: options["this-run"] })}`);
  }
  for (const [name, digest] of Object.entries(digests)) console.log(`[take-release-files] ${digest}  ${name}`);
  console.log(`[take-release-files] run ${runId} built all ${Object.keys(digests).length} files from tree ${tree}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, takenOutputs(digests, version));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main();
  } catch (error) {
    console.error(`[take-release-files] ${error instanceof Error ? error.message : String(error)}`);
    if (error?.unanswered) console.error(`[take-release-files] ${refusalAdvice({ unanswered: true })}`);
    process.exitCode = 1;
  }
}
