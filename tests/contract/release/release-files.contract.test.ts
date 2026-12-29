import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { REPORTED_ARTIFACTS, expectedReleaseFiles } from "../../../scripts/desktop-release/release-files/release-files.mjs";

/**
 * A release may ship files built before its tag. What makes that safe is written in two workflows:
 * `build-release-files.yml` builds without a secret, an input or a cache and attests only what its jobs
 * reported, and `release-macos.yml` passes every file through `take-release-files`, which no later job
 * can go around. Each rule here is proven by planting its break.
 */

const FILES = ".github/workflows/build-release-files.yml";
const RELEASE = ".github/workflows/release-macos.yml";

type Step = { name?: string; id?: string; uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, string>; [key: string]: unknown };
type Job = { needs?: string | string[]; if?: string; permissions?: Record<string, string>; outputs?: Record<string, string>; steps?: Step[]; uses?: string; [key: string]: unknown };
type Workflow = { on: Record<string, unknown>; permissions?: Record<string, string>; env?: unknown; jobs: Record<string, Job> };

const read = (source: string): Workflow => parse(source) as Workflow;
const needsOf = (job: Job): string[] => [job.needs ?? []].flat();
const stepsOf = (job: Job): Step[] => job.steps ?? [];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const writesOf = (job: Job) => Object.entries(job.permissions ?? {}).filter(([, level]) => level === "write").map(([scope]) => scope);

/** Why `build-release-files.yml` may not build what a release ships. */
function filesProblems(source: string): string[] {
  const workflow = read(source);
  const problems: string[] = [];
  const check = (holds: boolean, problem: string) => holds || problems.push(problem);
  check(same(Object.keys(workflow.on).sort(), ["workflow_call", "workflow_dispatch"]), `starts on ${Object.keys(workflow.on).join(", ")}`);
  check(Object.values(workflow.on).every((trigger) => trigger === null), "a start takes an input or a secret, so the commit no longer decides the files");
  check(same(workflow.permissions, { contents: "read" }), "the workflow token does more than read the source");

  const { "attest-release-files": attest, "bind-release-digests": bind, ...builds } = workflow.jobs;
  const code = source.replace(/^\s*#.*$/gm, "");
  check(!/\bsecrets\b|\binputs\b|\bvars\./.test(code), "a job reads a secret, an input or a repository variable");
  const uploads: Record<string, string[]> = {};
  for (const [name, job] of Object.entries(builds)) {
    check(job.environment === undefined, `${name} runs in an environment`);
    check(job.if === undefined && job["continue-on-error"] === undefined, `${name} may be skipped or ignored`);
    check(writesOf(job).length === 0, `${name} holds a write token`);
    for (const step of stepsOf(job)) {
      check(step.if === undefined && step["continue-on-error"] === undefined, `${name}: "${step.name}" may be skipped or ignored`);
      if (step.uses?.startsWith("actions/checkout@")) {
        check(step.with?.ref === "${{ github.sha }}", `${name} builds ${step.with?.ref ?? "the default ref"}, not the commit its attestation names`);
        check(String(step.with?.["persist-credentials"]) === "false", `${name} keeps the token in the checkout`);
      }
      if (step.uses?.startsWith("actions/upload-artifact@")) (uploads[name] ??= []).push(String(step.with?.name));
    }
  }
  const matrixArtifacts = ((builds["build-mcp-programs"].strategy as { matrix: { include: { artifact: string }[] } }).matrix.include).map(({ artifact }) => artifact);
  const uploadsOf = (job: string) =>
    (uploads[job] ?? []).flatMap((name) => (name.includes("${{ matrix.artifact }}") ? matrixArtifacts.map((artifact) => name.replace("${{ matrix.artifact }}", artifact)) : [name]));
  const reported: Record<string, Record<string, string[]>> = REPORTED_ARTIFACTS;
  check(same(Object.keys(uploads).sort(), Object.keys(reported).sort()), `files come from ${Object.keys(uploads).join(", ")}`);
  for (const [name, outputs] of Object.entries(reported)) {
    check(same(uploadsOf(name).sort(), Object.values(outputs).flat().sort()), `${name} uploads ${uploadsOf(name).join(", ")}, not the files it reports`);
    for (const output of Object.keys(outputs)) check(output in (builds[name].outputs ?? {}), `${name} has no ${output} output to bind`);
  }
  for (const name of Object.keys(reported)) {
    const runs = stepsOf(builds[name]).map((step) => step.run?.trim() ?? "");
    const emptiedAt = runs.indexOf("node scripts/desktop-release/empty-unshipped-tests.mjs");
    const builtAt = runs.findIndex((run) => /\b(?:pnpm install|pnpm mcp:build-binary|pnpm tauri build|desktop:build|desktop:release-artifact)/.test(run));
    check(emptiedAt > -1 && builtAt > emptiedAt, `${name} can read a test that may change without a new build`);
  }
  check(same(Object.values(reported).flatMap((outputs) => Object.values(outputs).flat()).sort(), Object.keys(expectedReleaseFiles("1.2.3")).sort()), "a file the release takes is reported by no job");

  // The one path from a build job's report to the signature: a job of this repository's own code checks it.
  check(same(needsOf(bind).sort(), Object.keys(reported).sort()), "the digests are bound without every job that reports one");
  check(same(Object.keys(bind).sort(), ["name", "needs", "outputs", "permissions", "runs-on", "steps", "timeout-minutes"]), `bind-release-digests has ${Object.keys(bind).join(", ")}`);
  check(same(bind.permissions, { contents: "read" }) && same(bind.outputs, { subjects: "${{ steps.bind.outputs.subjects }}" }), "bind-release-digests holds more than the source, or hands on something unchecked");
  const [checkout, command, ...others] = stepsOf(bind);
  check(others.length === 0 && checkout?.uses?.startsWith("actions/checkout@") === true && same(checkout.with, { "persist-credentials": false, ref: "${{ github.sha }}", "sparse-checkout": "scripts" }), "bind-release-digests runs more than this commit's own script");
  check(same(command, { name: command?.name, id: "bind", env: { NEEDS: "${{ toJSON(needs) }}" }, run: "node scripts/desktop-release/release-files/bind-release-digests.mjs" }), "the binding command changed");

  // Both app smokes must have rendered the map before anything is attested.
  for (const [job, driver, line] of [
    ["smoke-macos", 'verify-macos-app-launch.mjs "$app"', "[desktop-app-verify] launched "],
    ["smoke-linux", 'verify-linux-app-launch.mjs "--app=$app"', "[verify-linux\\] /en/topology/ rendered"],
    ["build-windows", 'verify-windows-app-launch.mjs "--app=$app"', "[verify-windows\\] /en/topology/ rendered"],
  ]) {
    const launch = stepsOf(builds[job] ?? {}).map((step) => step.run ?? "").find((run) => run.includes(driver)) ?? "";
    check(/(?:--require-webview-route|--route)=\/en\/topology\//.test(launch) && /--(?:webview-fixture-)?vault=/.test(launch) && launch.includes(line), `${job} attests an app whose map nobody saw render`);
  }
  const restRuns = stepsOf(builds["rest-macos"] ?? {}).map((step) => step.run?.trim() ?? "");
  check(restRuns.includes('node scripts/verify-macos/verify-macos-at-rest.mjs "$RUNNER_TEMP/macos-unsigned/bundle/macos/Ontology Atlas.app"'), "rest-macos attests an app nobody measured with its window closed, or by other limits");
  check(same(needsOf(attest).sort(), [...Object.keys(builds), "bind-release-digests"].sort()), "a file is attested before every build and smoke job passed");
  check(same(Object.keys(attest).sort(), ["name", "needs", "permissions", "runs-on", "steps", "timeout-minutes"]), `attest-release-files has ${Object.keys(attest).join(", ")}`);
  check(same([...writesOf(attest)].sort(), ["attestations", "id-token"]), "attest-release-files holds another write");
  check(stepsOf(attest).length === 1 && same(Object.keys(stepsOf(attest)[0]).sort(), ["name", "uses", "with"]) && stepsOf(attest)[0].uses!.startsWith("actions/attest-build-provenance@"), "the job that signs runs something besides the attestation action");
  check(same(stepsOf(attest)[0].with, { "subject-checksums": "${{ needs.bind-release-digests.outputs.subjects }}" }), "a digest is attested that no one bound to the job that built it");
  return problems;
}

/** Whether `name` waits, through any chain of `needs`, for `target`. */
function follows(jobs: Record<string, Job>, name: string, target: string): boolean {
  return needsOf(jobs[name]).some((need) => need === target || follows(jobs, need, target));
}

/** Why a release could ship a file `take-release-files` did not verify. */
function releaseProblems(source: string): string[] {
  const { jobs } = read(source);
  const problems: string[] = [];
  const check = (holds: boolean, problem: string) => holds || problems.push(problem);
  const { "find-release-files": find, "build-release-files": build, "take-release-files": take } = jobs;

  check(writesOf(find).length === 0 && writesOf(take).length === 0, "finding or taking files holds a write token");
  check(same(build.uses, `./${FILES}`) && build.with === undefined && build.secrets === undefined, "the release builds files through something other than the files workflow, or hands it a secret");
  // The in-run build checks out main's head, so it may build only when that is the admitted commit.
  check(build.if === "${{ needs.find-release-files.outputs.run == '' && needs.admit-release.outputs.release_sha == github.sha }}", "the release builds its files under another condition");
  check(
    take.if ===
      "${{ !cancelled() && needs.admit-release.result == 'success' && needs.find-release-files.result == 'success' && (needs.build-release-files.result == 'success' || (needs.build-release-files.result == 'skipped' && needs.find-release-files.outputs.run != '')) }}",
    "files are taken although neither a finished run nor this release's build supplied them",
  );
  check(take.environment === undefined && !JSON.stringify(take).includes("secrets."), "the job that reads unverified files holds a secret");

  const steps = stepsOf(take);
  const downloadAt = steps.findIndex((step) => step.uses?.startsWith("actions/download-artifact@"));
  const verifyAt = steps.findIndex((step) => step.run?.includes("release-files/take-release-files.mjs"));
  const uploadAt = steps.findIndex((step) => step.uses?.startsWith("actions/upload-artifact@"));
  check(downloadAt > -1 && downloadAt < verifyAt && verifyAt < uploadAt, "files are handed over before they are verified");
  check(steps.every((step) => step.if === undefined && step["continue-on-error"] === undefined) && take["continue-on-error"] === undefined, "the verification may be skipped or ignored");
  check(
    steps[verifyAt]?.run?.trim() ===
      'node scripts/desktop-release/release-files/take-release-files.mjs --repo="$GITHUB_REPOSITORY" --sha="$RELEASE_SHA" --tree="$RELEASE_TREE" --channel="$RELEASE_CHANNEL" --run="$FILES_RUN" --this-run="$GITHUB_RUN_ID" --dir=release-files --version="$RELEASE_VERSION"',
    "the verification command changed",
  );
  check(
    steps[verifyAt]?.env?.RELEASE_SHA === "${{ needs.admit-release.outputs.release_sha }}" && steps[verifyAt]?.env?.RELEASE_TREE === "${{ needs.admit-release.outputs.release_tree }}" && steps[verifyAt]?.env?.RELEASE_CHANNEL === "${{ needs.admit-release.outputs.release_channel }}",
    "the files are verified against something other than the admitted commit, its tree and its channel",
  );
  check(
    (take.env as Record<string, string>)?.FILES_RUN === "${{ needs.find-release-files.outputs.run || github.run_id }}" && steps[downloadAt]?.with?.["run-id"] === "${{ env.FILES_RUN }}",
    "the files come from a run other than the one they are verified against",
  );

  // The artifacts this job hands over are the only way a built file enters the rest of the release.
  const taken = steps.filter((step) => step.uses?.startsWith("actions/upload-artifact@")).map((step) => String(step.with?.name));
  check(taken.length === Object.keys(expectedReleaseFiles("1.2.3")).length, "a built artifact is not handed over");
  for (const [name, job] of Object.entries(jobs)) {
    for (const step of stepsOf(job)) {
      const asked = String(step.with?.name ?? step.with?.pattern ?? "");
      if (name !== "take-release-files" && step.uses?.startsWith("actions/download-artifact@")) {
        check(!asked.startsWith("release-files") && asked !== "", `${name} downloads ${asked || "every artifact"} around the verification`);
        check(step.with?.["run-id"] === undefined, `${name} downloads from another run`);
        if (taken.includes(asked)) check(follows(jobs, name, "take-release-files"), `${name} reads ${asked} without waiting for the verification`);
      }
      if (name !== "take-release-files" && step.uses?.startsWith("actions/upload-artifact@")) check(!taken.includes(asked), `${name} replaces the verified ${asked}`);
    }
    // GitHub skips every job after a skipped one unless it states its own condition, and a condition
    // that does not name each need would run it after a failure.
    if (name !== "take-release-files" && follows(jobs, name, "build-release-files")) {
      const condition = job.if ?? "";
      check(/^\$\{\{ (?:!cancelled\(\)|always\(\)) && /.test(condition), `${name} is skipped whenever the files were built before the release`);
      for (const need of needsOf(job)) check(condition.includes(`needs.${need}.result == 'success'`), `${name} runs although ${need} did not pass`);
      check(!condition.includes("||"), `${name} has an alternative to its needs passing`);
    }
  }
  return problems;
}

/** Expressions that name a job, an output or a step that does not exist: GitHub reads each as an empty text. */
function referenceProblems(source: string): string[] {
  const { jobs } = read(source);
  const problems: string[] = [];
  for (const [name, job] of Object.entries(jobs)) {
    const text = JSON.stringify(job);
    for (const [, need, field, output] of text.matchAll(/\bneeds\.([\w-]+)\.(result|outputs)(?:\.([\w-]+))?/g)) {
      if (!needsOf(job).includes(need)) problems.push(`${name} reads ${need} without needing it`);
      else if (field === "outputs" && !jobs[need].uses && !(output in (jobs[need].outputs ?? {}))) problems.push(`${name} reads ${need}'s missing output ${output}`);
    }
    for (const need of needsOf(job)) if (!(need in jobs)) problems.push(`${name} needs the missing job ${need}`);
    const ids = stepsOf(job).map((step) => step.id);
    for (const [, id] of text.matchAll(/\bsteps\.([\w-]+)\.outputs\./g)) if (!ids.includes(id)) problems.push(`${name} reads the missing step ${id}`);
  }
  return problems;
}

describe("release files built before the tag", () => {
  const files = readFileSync(FILES, "utf8");
  const release = readFileSync(RELEASE, "utf8");

  it("builds from the commit alone, with no secret, input or cache, and attests what every job reported", () => {
    expect(filesProblems(files)).toEqual([]);
  });

  it("takes every built file through one verification that no later job goes around", () => {
    expect(releaseProblems(release)).toEqual([]);
    // Idle-scan guard: the graph walk above must have reached the jobs that sign and publish.
    const { jobs } = read(release);
    for (const job of ["sign-macos", "sign-linux", "sign-macos-mcp-program", "stage-macos", "attest-release", "publish-macos", "list-mcp-registry"]) {
      expect(follows(jobs, job, "build-release-files"), job).toBe(true);
    }
  });

  it("names only jobs, outputs and steps that exist", () => {
    expect(referenceProblems(files)).toEqual([]);
    expect(referenceProblems(release)).toEqual([]);
  });

  const planted: [string, (source: string) => string[], string | RegExp, string][] = [
    ["a pull request can start the build", filesProblems, "  workflow_dispatch:\n", "  workflow_dispatch:\n  pull_request:\n"],
    ["the dispatch takes an input", filesProblems, "  workflow_dispatch:\n", "  workflow_dispatch:\n    inputs:\n      ref:\n        type: string\n"],
    ["a build reads a secret", filesProblems, '          ATLAS_BUILD_SKIP_TYPECHECK: "1"\n', '          ATLAS_BUILD_SKIP_TYPECHECK: "1"\n          KEY: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}\n'],
    ["a build can read a test", filesProblems, /( {2}build-windows:\n[\s\S]*?) {6}- name: Empty the tests nothing ships from\n.*\n/, "$1"],
    ["a build enters the signing environment", filesProblems, "    runs-on: windows-2022\n", "    runs-on: windows-2022\n    environment: release-signing\n"],
    ["a build checks out another ref", filesProblems, "          ref: ${{ github.sha }}\n", "          ref: main\n"],
    ["a build gains a write token", filesProblems, "    runs-on: windows-2022\n", "    runs-on: windows-2022\n    permissions:\n      contents: write\n"],
    ["files are attested without the Linux smoke", filesProblems, /smoke-linux, (?=bind-release-digests\])/, ""],
    ["files are attested without the macOS smoke", filesProblems, /smoke-macos, (?=rest-macos, smoke-linux, bind)/, ""],
    ["files are attested without the reading at rest", filesProblems, /rest-macos, (?=smoke-linux, bind)/, ""],
    ["the reading at rest is cut short", filesProblems, 'verify-macos-at-rest.mjs "$RUNNER_TEMP/macos-unsigned/bundle/macos/Ontology Atlas.app"', 'verify-macos-at-rest.mjs "$RUNNER_TEMP/macos-unsigned/bundle/macos/Ontology Atlas.app" --read=10'],
    ["the macOS smoke opens no map", filesProblems, " --require-webview-route=/en/topology/", ""],
    ["the Windows build only starts the app", filesProblems, " --route=/en/topology/) -join", ") -join"],
    ["a build job uploads another job's file", filesProblems, "          name: release-files-linux\n          path: linux-upload\n          if-no-files-found: error\n", "          name: release-files-macos\n          path: linux-upload\n          if-no-files-found: error\n"],
    ["a build job's report is attested unbound", filesProblems, "${{ needs.bind-release-digests.outputs.subjects }}", "${{ needs.build-linux.outputs.sha256sums }}"],
    ["the binding may fail", filesProblems, "        id: bind\n", "        id: bind\n        continue-on-error: true\n"],
    ["the binding job installs packages", filesProblems, "        id: bind\n", "        id: bind\n        shell: bash -c 'pnpm install'\n"],
    ["the attesting job runs a command", filesProblems, "      # `sha256sum`'s own format;", "      - run: echo hi\n      # `sha256sum`'s own format;"],
    ["the macOS digest is not bound", filesProblems, "needs: [build-mcp-programs, build-intel-mcp-program, build-macos, build-windows, build-linux]\n", "needs: [build-mcp-programs, build-intel-mcp-program, build-windows, build-linux]\n"],
    ["the Defender scan may fail", filesProblems, "      - name: Scan installer with Microsoft Defender\n", "      - name: Scan installer with Microsoft Defender\n        continue-on-error: true\n"],
    ["the verification may fail", releaseProblems, "        id: take\n", "        id: take\n        continue-on-error: true\n"],
    ["the verification reads the branch's tree", releaseProblems, /( {8}id: take\n[\s\S]*?RELEASE_TREE: )\$\{\{ needs\.admit-release\.outputs\.release_tree \}\}/, "$1${{ github.sha }}"],
    ["a beta is verified as a stable, which takes an older tree", releaseProblems, /( {8}id: take\n[\s\S]*?RELEASE_CHANNEL: )\$\{\{ needs\.admit-release\.outputs\.release_channel \}\}/, "$1stable"],
    ["files come from a run that is not verified", releaseProblems, "          run-id: ${{ env.FILES_RUN }}\n", "          run-id: 1\n"],
    ["the release builds main's head for an older tag", releaseProblems, " && needs.admit-release.outputs.release_sha == github.sha }}", " }}"],
    ["files are taken after a failed build", releaseProblems, "(needs.build-release-files.result == 'success' || ", "(needs.build-release-files.result != 'cancelled' || "],
    ["signing reads the unverified artifact", releaseProblems, /(\n {2}sign-macos:\n[\s\S]*?name: )ontology-atlas-unsigned-macos-aarch64/, "$1release-files-macos"],
    ["signing no longer waits for the verification", releaseProblems, /(sign-linux:\n(?: {4}.*\n)*? {4}needs: \[admit-release, check-release-credentials), take-release-files\]/, "$1]"],
    ["publishing is skipped after a prepared build", releaseProblems, /(publish-macos:\n(?: {4}.*\n)*?) {4}if: .*\n/, "$1"],
    ["publishing runs although the attestation failed", releaseProblems, /(publish-macos:\n(?: {4}.*\n)*? {4}if: .*?) && needs\.attest-release\.result == 'success'/, "$1"],
    ["a job reads an output nobody writes", referenceProblems, "needs.take-release-files.outputs.macos_sha256", "needs.take-release-files.outputs.mac_sha256"],
    ["a job reads a job it does not need", referenceProblems, "needs.take-release-files.outputs.macos_sha256", "needs.stage-macos.result"],
    ["the release hands the build its secrets", releaseProblems, "    uses: ./.github/workflows/build-release-files.yml\n", "    uses: ./.github/workflows/build-release-files.yml\n    secrets: inherit\n"],
  ];
  it.each(planted)("probe: turns red when %s", (_label, problems, from, to) => {
    const source = problems === filesProblems ? files : release;
    const changed = source.replace(from, to);
    expect(changed, "planted text not found").not.toBe(source);
    expect(problems(changed)).not.toEqual([]);
  });
});
