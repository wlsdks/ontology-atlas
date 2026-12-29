import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { BUILDS, expectedReleaseFiles, filesOfBuild } from "../../../scripts/desktop-release/release-files/release-files.mjs";

/**
 * A release may ship files built before its tag. What makes that safe is written in three workflows:
 * two build without a secret, an input or a cache and attest only what their jobs reported, and
 * `release-macos.yml` passes every file through `take-release-files`, which no later job can go around. Each rule here is proven by planting its break.
 */

const RELEASE = ".github/workflows/release-macos.yml";

type Step = { name?: string; id?: string; uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, string>; [key: string]: unknown };
type Job = { needs?: string | string[]; if?: string; permissions?: Record<string, string>; outputs?: Record<string, string>; steps?: Step[]; uses?: string; [key: string]: unknown };
type Workflow = { on: Record<string, unknown>; permissions?: Record<string, string>; env?: unknown; jobs: Record<string, Job> };

const read = (source: string): Workflow => parse(source) as Workflow;
const needsOf = (job: Job): string[] => [job.needs ?? []].flat();
const stepsOf = (job: Job): Step[] => job.steps ?? [];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const writesOf = (job: Job) => Object.entries(job.permissions ?? {}).filter(([, level]) => level === "write").map(([scope]) => scope);

type Build = (typeof BUILDS)[keyof typeof BUILDS];

/** What stands apart in each build: the jobs that bind and sign its digests, and where its apps must have opened a map. */
const SHAPE_OF: Record<string, { bind: string; attest: string; maps: string[][] }> = {
  [BUILDS.windowsAndLinux.file]: {
    bind: "bind-release-digests",
    attest: "attest-release-files",
    maps: [
      ["smoke-linux", 'verify-linux-app-launch.mjs "--app=$app"', "[verify-linux\\] /en/topology/ rendered"],
      ["build-windows", 'verify-windows-app-launch.mjs "--app=$app"', "[verify-windows\\] /en/topology/ rendered"],
    ],
  },
  [BUILDS.macos.file]: {
    bind: "bind-macos-digests",
    attest: "attest-macos-files",
    maps: [["build-macos", 'verify-macos-app-launch.mjs "$app"', "[desktop-app-verify] launched "]],
  },
};

/** Why the workflow of `build` may not build what a release ships. */
function filesProblems(source: string, build: Build): string[] {
  const workflow = read(source);
  const shape = SHAPE_OF[build.file];
  const problems: string[] = [];
  const check = (holds: boolean, problem: string) => holds || problems.push(problem);
  check(same(Object.keys(workflow.on), ["workflow_dispatch"]), `starts on ${Object.keys(workflow.on).join(", ")}`);
  check(Object.values(workflow.on).every((trigger) => trigger === null), "a start takes an input or a secret, so the commit no longer decides the files");
  check(same(workflow.permissions, { contents: "read" }), "the workflow token does more than read the source");

  const { [shape.attest]: attest, [shape.bind]: bind, ...builds } = workflow.jobs;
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
  const matrixArtifacts = ((builds["build-mcp-programs"]?.strategy as { matrix: { include: { artifact: string }[] } } | undefined)?.matrix.include ?? []).map(({ artifact }) => artifact);
  const uploadsOf = (job: string) =>
    (uploads[job] ?? []).flatMap((name) => (name.includes("${{ matrix.artifact }}") ? matrixArtifacts.map((artifact) => name.replace("${{ matrix.artifact }}", artifact)) : [name]));
  const reported: Record<string, Record<string, string[]>> = build.reported;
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
  check(same(Object.values(reported).flatMap((outputs) => Object.values(outputs).flat()).sort(), Object.keys(filesOfBuild(build, "1.2.3")).sort()), "a file the release takes is reported by no job");

  // The one path from a build job's report to the signature: a job of this repository's own code checks it.
  check(same(needsOf(bind).sort(), Object.keys(reported).sort()), "the digests are bound without every job that reports one");
  check(same(Object.keys(bind).sort(), ["name", "needs", "outputs", "permissions", "runs-on", "steps", "timeout-minutes"]), `${shape.bind} has ${Object.keys(bind).join(", ")}`);
  check(same(bind.permissions, { contents: "read" }) && same(bind.outputs, { subjects: "${{ steps.bind.outputs.subjects }}" }), "the binding job holds more than the source, or hands on something unchecked");
  const [checkout, command, ...others] = stepsOf(bind);
  check(others.length === 0 && checkout?.uses?.startsWith("actions/checkout@") === true && same(checkout.with, { "persist-credentials": false, ref: "${{ github.sha }}", "sparse-checkout": "scripts" }), "the binding job runs more than this commit's own script");
  check(same(command, { name: command?.name, id: "bind", env: { NEEDS: "${{ toJSON(needs) }}" }, run: `node scripts/desktop-release/release-files/bind-release-digests.mjs --workflow=${build.file}` }), "the binding command changed");

  // Every app must have rendered the map before anything is attested.
  for (const [job, driver, line] of shape.maps) {
    const launch = stepsOf(builds[job] ?? {}).map((step) => step.run ?? "").find((run) => run.includes(driver)) ?? "";
    check(/(?:--require-webview-route|--route)=\/en\/topology\//.test(launch) && /--(?:webview-fixture-)?vault=/.test(launch) && launch.includes(line), `${job} attests an app whose map nobody saw render`);
  }
  if (build === BUILDS.macos) {
    const runs = stepsOf(builds["build-macos"]).map((step) => step.run?.trim() ?? "");
    const at = (part: string) => runs.findIndex((run) => run.includes(part));
    const [packed, unpacked, launched, rested] = ['-cf "$RUNNER_TEMP/macos-unsigned.tar"', '-xf "$RUNNER_TEMP/macos-unsigned.tar"', "verify-macos-app-launch.mjs", "verify-macos-at-rest.mjs"].map(at);
    check(runs[rested] === 'node scripts/verify-macos/verify-macos-at-rest.mjs "$RUNNER_TEMP/unpacked/bundle/macos/Ontology Atlas.app"', "an app is attested that nobody measured with its window closed, or by other limits");
    check(packed > -1 && packed < unpacked && unpacked < launched && launched < rested && runs[launched].includes('app="$RUNNER_TEMP/unpacked/'), "what was opened is not what was packed");
  }
  check(same(needsOf(attest).sort(), [...Object.keys(builds), shape.bind].sort()), "a file is attested before every build and smoke job passed");
  check(same(Object.keys(attest).sort(), ["name", "needs", "permissions", "runs-on", "steps", "timeout-minutes"]), `${shape.attest} has ${Object.keys(attest).join(", ")}`);
  check(same([...writesOf(attest)].sort(), ["attestations", "id-token"]), "the attesting job holds another write");
  check(stepsOf(attest).length === 1 && same(Object.keys(stepsOf(attest)[0]).sort(), ["name", "uses", "with"]) && stepsOf(attest)[0].uses!.startsWith("actions/attest-build-provenance@"), "the job that signs runs something besides the attestation action");
  check(same(stepsOf(attest)[0].with, { "subject-checksums": `\${{ needs.${shape.bind}.outputs.subjects }}` }), "a digest is attested that no one bound to the job that built it");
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
  const { "find-release-files": find, "take-release-files": take } = jobs;

  check(writesOf(find).length === 0 && writesOf(take).length === 0, "finding or taking files holds a write token");
  check(take.environment === undefined && !JSON.stringify(take).includes("secrets."), "the job that reads unverified files holds a secret");

  const steps = stepsOf(take);
  const downloads = steps.filter((step) => step.uses?.startsWith("actions/download-artifact@"));
  const downloadAt = steps.indexOf(downloads.at(-1) as Step);
  const verifyAt = steps.findIndex((step) => step.run?.includes("release-files/take-release-files.mjs"));
  const uploadAt = steps.findIndex((step) => step.uses?.startsWith("actions/upload-artifact@"));
  check(downloadAt > -1 && downloadAt < verifyAt && verifyAt < uploadAt, "files are handed over before they are verified");
  check(steps.every((step) => step.if === undefined && step["continue-on-error"] === undefined) && take["continue-on-error"] === undefined, "the verification may be skipped or ignored");
  check(
    steps[verifyAt]?.run?.trim() ===
      'node scripts/desktop-release/release-files/take-release-files.mjs --repo="$GITHUB_REPOSITORY" --sha="$RELEASE_SHA" --tree="$RELEASE_TREE" --channel="$RELEASE_CHANNEL" --windows-linux-run="$WINDOWS_LINUX_RUN" --macos-run="$MACOS_RUN" --dir=release-files --version="$RELEASE_VERSION"',
    "the verification command changed",
  );
  check(
    steps[verifyAt]?.env?.RELEASE_SHA === "${{ needs.admit-release.outputs.release_sha }}" && steps[verifyAt]?.env?.RELEASE_TREE === "${{ needs.admit-release.outputs.release_tree }}" && steps[verifyAt]?.env?.RELEASE_CHANNEL === "${{ needs.admit-release.outputs.release_channel }}",
    "the files are verified against something other than the admitted commit, its tree and its channel",
  );
  check(
    same(take.env, { WINDOWS_LINUX_RUN: "${{ needs.find-release-files.outputs.windows_linux_run }}", MACOS_RUN: "${{ needs.find-release-files.outputs.macos_run }}" }) &&
      same(downloads.map((step) => [step.with?.["run-id"], step.with?.path]), [["${{ env.WINDOWS_LINUX_RUN }}", `release-files/${BUILDS.windowsAndLinux.folder}`], ["${{ env.MACOS_RUN }}", `release-files/${BUILDS.macos.folder}`]]),
    "the files come from runs other than those they are verified against, or two runs share a folder",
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
    check(job.if === undefined, `${name} states a condition, which may run it although something it needs failed`);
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
  const [files, macFiles] = [BUILDS.windowsAndLinux, BUILDS.macos].map(({ path }) => readFileSync(path, "utf8"));
  const otherFiles = (source: string) => filesProblems(source, BUILDS.windowsAndLinux);
  const macosFiles = (source: string) => filesProblems(source, BUILDS.macos);
  const release = readFileSync(RELEASE, "utf8");

  it("builds from the commit alone, with no secret, input or cache, and attests what every job reported", () => {
    expect(otherFiles(files)).toEqual([]);
    expect(macosFiles(macFiles)).toEqual([]);
  });

  it("takes every built file through one verification that no later job goes around", () => {
    expect(releaseProblems(release)).toEqual([]);
    // Idle-scan guard: the graph walk above must have reached the jobs that sign and publish.
    const { jobs } = read(release);
    for (const job of ["sign-macos", "sign-linux", "stage-macos", "attest-release", "publish-macos", "list-mcp-registry"]) {
      expect(follows(jobs, job, "take-release-files"), job).toBe(true);
    }
  });

  it("names only jobs, outputs and steps that exist", () => {
    expect(referenceProblems(files)).toEqual([]);
    expect(referenceProblems(macFiles)).toEqual([]);
    expect(referenceProblems(release)).toEqual([]);
  });

  const planted: [string, (source: string) => string[], string | RegExp, string][] = [
    ["a pull request can start the build", otherFiles, "  workflow_dispatch:\n", "  workflow_dispatch:\n  pull_request:\n"],
    ["the dispatch takes an input", otherFiles, "  workflow_dispatch:\n", "  workflow_dispatch:\n    inputs:\n      ref:\n        type: string\n"],
    ["a build reads a secret", otherFiles, '          ATLAS_BUILD_SKIP_TYPECHECK: "1"\n', '          ATLAS_BUILD_SKIP_TYPECHECK: "1"\n          KEY: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}\n'],
    ["a build can read a test", otherFiles, /( {2}build-windows:\n[\s\S]*?) {6}- name: Empty the tests nothing ships from\n.*\n/, "$1"],
    ["a build enters the signing environment", otherFiles, "    runs-on: windows-2022\n", "    runs-on: windows-2022\n    environment: release-signing\n"],
    ["a build checks out another ref", otherFiles, "          ref: ${{ github.sha }}\n", "          ref: main\n"],
    ["a build gains a write token", otherFiles, "    runs-on: windows-2022\n", "    runs-on: windows-2022\n    permissions:\n      contents: write\n"],
    ["files are attested without the Linux smoke", otherFiles, /smoke-linux, (?=bind-release-digests\])/, ""],
    ["the app is attested without the reading at rest", macosFiles, /( {6}- name: Close the built app's window[^\n]*\n) {8}run: .*\n/, "$1        run: echo skipped\n"],
    ["the reading at rest is cut short", macosFiles, 'verify-macos-at-rest.mjs "$RUNNER_TEMP/unpacked/bundle/macos/Ontology Atlas.app"', 'verify-macos-at-rest.mjs "$RUNNER_TEMP/unpacked/bundle/macos/Ontology Atlas.app" --read=10'],
    ["the app of the build folder is opened, not the packed one", macosFiles, 'app="$RUNNER_TEMP/unpacked/', 'app="src-tauri/target/release/'],
    ["the macOS launch opens no map", macosFiles, " --require-webview-route=/en/topology/", ""],
    ["the Windows build only starts the app", otherFiles, " --route=/en/topology/) -join", ") -join"],
    ["a build job uploads another job's file", otherFiles, "          name: release-files-linux\n          path: linux-upload\n          if-no-files-found: error\n", "          name: release-files-macos\n          path: linux-upload\n          if-no-files-found: error\n"],
    ["a build job's report is attested unbound", otherFiles, "${{ needs.bind-release-digests.outputs.subjects }}", "${{ needs.build-linux.outputs.sha256sums }}"],
    ["the binding may fail", otherFiles, "        id: bind\n", "        id: bind\n        continue-on-error: true\n"],
    ["the binding job installs packages", otherFiles, "        id: bind\n", "        id: bind\n        shell: bash -c 'pnpm install'\n"],
    ["the attesting job runs a command", otherFiles, "      # `sha256sum`'s own format;", "      - run: echo hi\n      # `sha256sum`'s own format;"],
    ["the macOS digest is not bound", macosFiles, "needs: [build-intel-mcp-program, build-macos]\n", "needs: [build-intel-mcp-program]\n"],
    ["the Defender scan may fail", otherFiles, "      - name: Scan installer with Microsoft Defender\n", "      - name: Scan installer with Microsoft Defender\n        continue-on-error: true\n"],
    ["the verification may fail", releaseProblems, "        id: take\n", "        id: take\n        continue-on-error: true\n"],
    ["the verification reads the branch's tree", releaseProblems, /( {8}id: take\n[\s\S]*?RELEASE_TREE: )\$\{\{ needs\.admit-release\.outputs\.release_tree \}\}/, "$1${{ github.sha }}"],
    ["a beta is verified as a stable, which takes an older tree", releaseProblems, /( {8}id: take\n[\s\S]*?RELEASE_CHANNEL: )\$\{\{ needs\.admit-release\.outputs\.release_channel \}\}/, "$1stable"],
    ["files come from a run that is not verified", releaseProblems, "          run-id: ${{ env.MACOS_RUN }}\n", "          run-id: 1\n"],
    ["one run could replace a file of the other", releaseProblems, "          path: release-files/macos\n", "          path: release-files/windows-linux\n"],
    ["signing reads the unverified artifact", releaseProblems, /(\n {2}sign-macos:\n[\s\S]*?name: )ontology-atlas-unsigned-macos-aarch64/, "$1release-files-macos"],
    ["signing no longer waits for the verification", releaseProblems, /(sign-linux:\n(?: {4}.*\n)*? {4}needs: \[.*), take-release-files, /, "$1, "],
    ["publishing runs although the attestation failed", releaseProblems, "    name: Publish Desktop Release\n", "    name: Publish Desktop Release\n    if: ${{ !cancelled() }}\n"],
    ["a job reads an output nobody writes", referenceProblems, "needs.take-release-files.outputs.macos_sha256", "needs.take-release-files.outputs.mac_sha256"],
    ["a job reads a job it does not need", referenceProblems, "needs.take-release-files.outputs.macos_sha256", "needs.stage-macos.result"],
  ];
  it.each(planted)("probe: turns red when %s", (_label, problems, from, to) => {
    const source = problems === otherFiles ? files : problems === macosFiles ? macFiles : release;
    const changed = source.replace(from, to);
    expect(changed, "planted text not found").not.toBe(source);
    expect(problems(changed)).not.toEqual([]);
  });
});
